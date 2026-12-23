import * as NodeSqliteClient from "@ntpo/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { runMigrations } from "./Migrations.ts";

interface SchemaObject {
  readonly type: string;
  readonly name: string;
  readonly sql: string;
}

interface Schema {
  readonly objects: ReadonlyMap<string, SchemaObject>;
  readonly columns: ReadonlyMap<string, ReadonlyArray<string>>;
}

const readSchema = Effect.fn("readSchema")(function* (sql: SqlClient.SqlClient) {
  const rows = yield* sql<SchemaObject>`SELECT type, name, sql FROM sqlite_master
    WHERE name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY rowid`;
  const columns = new Map<string, ReadonlyArray<string>>();
  for (const row of rows) {
    if (row.type !== "table") continue;
    const info = yield* sql<{
      readonly name: string;
    }>`SELECT name FROM pragma_table_xinfo(${row.name})`;
    columns.set(
      row.name,
      info.map(({ name }) => name),
    );
  }
  return { objects: new Map(rows.map((row) => [row.name, row])), columns } satisfies Schema;
});

const freshSchema = (toMigrationInclusive: number | undefined) =>
  runMigrations({ toMigrationInclusive }).pipe(
    Effect.andThen(SqlClient.SqlClient),
    Effect.flatMap(readSchema),
    Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" })),
  );

const normalized = (text: string) => text.replace(/\s+/g, " ").replace(/\s*([(),])\s*/g, "$1");

const sameObject = (left: SchemaObject | undefined, right: SchemaObject | undefined) =>
  left !== undefined &&
  right !== undefined &&
  left.type === right.type &&
  normalized(left.sql) === normalized(right.sql);

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

const dropStatement = ({ type, name }: SchemaObject) =>
  `DROP ${type.toUpperCase()} IF EXISTS ${quoted(name)}`;

export const rewindSchemaTo = Effect.fn("rewindSchemaTo")(function* (
  sql: SqlClient.SqlClient,
  migrationId: number,
) {
  const target = yield* freshSchema(migrationId);
  const latest = yield* freshSchema(undefined);
  const unsupported = [...target.objects.values()].flatMap((object) => {
    if (object.type !== "table") return [];
    const later = latest.columns.get(object.name);
    if (later === undefined) return [`table ${object.name} removed`];
    return (target.columns.get(object.name) ?? [])
      .filter((column) => !later.includes(column))
      .map((column) => `column ${object.name}.${column} removed`);
  });
  if (unsupported.length > 0) {
    return yield* Effect.die(
      new Error(`Cannot rewind to migration ${migrationId}: ${unsupported.join(", ")}`),
    );
  }
  const changed = [...latest.objects.values()].filter(
    (object) => !sameObject(object, target.objects.get(object.name)),
  );
  for (const object of changed) {
    if (object.type !== "table") yield* sql.unsafe(dropStatement(object));
  }
  for (const [table, columns] of latest.columns) {
    const kept = target.columns.get(table);
    if (kept === undefined) continue;
    for (const column of columns) {
      if (!kept.includes(column)) {
        yield* sql.unsafe(`ALTER TABLE ${quoted(table)} DROP COLUMN ${quoted(column)}`);
      }
    }
  }
  const tablesToDrop = changed
    .toReversed()
    .filter((object) => object.type === "table" && !target.objects.has(object.name));
  // Drop virtual tables first so SQLite removes their FTS shadow tables instead of rejecting drops.
  const isVirtualTable = (object: SchemaObject) => /^CREATE\s+VIRTUAL\s+TABLE\b/i.test(object.sql);
  for (const object of tablesToDrop) {
    if (isVirtualTable(object)) yield* sql.unsafe(dropStatement(object));
  }
  const remainingTables = new Set(
    (yield* sql<{
      readonly name: string;
    }>`SELECT name FROM sqlite_master WHERE type = 'table'`).map(({ name }) => name),
  );
  for (const object of tablesToDrop) {
    if (!isVirtualTable(object) && remainingTables.has(object.name)) {
      yield* sql.unsafe(dropStatement(object));
    }
  }
  for (const object of target.objects.values()) {
    if (object.type !== "table" && !sameObject(object, latest.objects.get(object.name))) {
      yield* sql.unsafe(object.sql);
    }
  }
  const rewound = yield* readSchema(sql);
  const mismatched = [...new Set([...target.objects.keys(), ...latest.objects.keys()])].filter(
    (name) => {
      const expected = target.objects.get(name);
      const actual = rewound.objects.get(name);
      return expected === undefined ? actual !== undefined : !sameObject(expected, actual);
    },
  );
  if (mismatched.length > 0) {
    return yield* Effect.die(
      new Error(`Rewind to migration ${migrationId} left ${mismatched.join(", ")} different`),
    );
  }
});
