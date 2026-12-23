import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { carryRenamedPath } from "./renamedStatePath.ts";

it.effect("moves a pre-ntpo folder and keeps an existing current one", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const root = yield* fs.makeTempDirectoryScoped();
    yield* fs.makeDirectory(`${root}/old-bot/skills`, { recursive: true });
    yield* fs.writeFileString(`${root}/old-bot/memory.md`, "notes");
    yield* carryRenamedPath(`${root}/old-bot`, `${root}/ntpo-bot`);
    assert.strictEqual(yield* fs.readFileString(`${root}/ntpo-bot/memory.md`), "notes");
    assert.isTrue(yield* fs.exists(`${root}/ntpo-bot/skills`));
    assert.isFalse(yield* fs.exists(`${root}/old-bot`));

    yield* fs.writeFileString(`${root}/old-pin`, "old");
    yield* fs.writeFileString(`${root}/ntpo-pin`, "new");
    yield* carryRenamedPath(`${root}/old-pin`, `${root}/ntpo-pin`);
    assert.strictEqual(yield* fs.readFileString(`${root}/ntpo-pin`), "new");
    assert.strictEqual(yield* fs.readFileString(`${root}/old-pin`), "old");

    yield* carryRenamedPath(`${root}/missing`, `${root}/ntpo-missing`);
    assert.isFalse(yield* fs.exists(`${root}/ntpo-missing`));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
