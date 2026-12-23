import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { schema } from "../../research/workbench/schema.ts";
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  for (const statement of schema) yield* sql.unsafe(statement);
});
