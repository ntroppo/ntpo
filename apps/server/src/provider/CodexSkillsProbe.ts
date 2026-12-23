// @effect-diagnostics-next-line nodeBuiltinImport:off -- hash launch identities without retaining credentials as cache keys.
import * as NodeCrypto from "node:crypto";
import * as Effect from "effect/Effect";
import * as CodexErrors from "effect-codex-app-server/errors";
import { providerProbeEnvironment } from "@ntpo/provider-core/server/snapshotProbe";
import { withCodexAppServerClient } from "./CodexProvider.ts";
import { parseCodexSkillsListResponse } from "./codexSkillsList.ts";
import { makeCodexSkillsPool } from "./CodexSkillsPool.ts";

type Input = Parameters<typeof withCodexAppServerClient>[0];

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, stable(item)]),
    );
  return value;
}

export function codexSkillsIdentity(input: Input): string {
  const launch = { ...input, cwd: "" };
  return NodeCrypto.createHash("sha256")
    .update(JSON.stringify(stable(launch)))
    .digest("hex");
}

export const makeCodexSkillsProbe = Effect.fn("CodexSkillsProbe.make")(function* () {
  const pending = new Map<string, { input: Input; users: number }>();
  const helpers = yield* makeCodexSkillsPool((key: string) =>
    Effect.suspend(() => {
      const launch = pending.get(key)?.input;
      return launch === undefined
        ? Effect.fail(
            new CodexErrors.CodexAppServerSpawnError({
              command: "codex app-server",
              cause: "Missing probe launch identity",
            }),
          )
        : withCodexAppServerClient(launch).pipe(Effect.map(({ client }) => client));
    }),
  );
  return Effect.fn("CodexSkillsProbe.probe")(function* (input: Input) {
    const launch = {
      ...input,
      environment: providerProbeEnvironment(input.environment ?? process.env),
    };
    const key = codexSkillsIdentity(launch);
    const entry = pending.get(key);
    if (entry === undefined && pending.size >= 8)
      return yield* new CodexErrors.CodexAppServerSpawnError({
        command: "codex app-server",
        cause: "Too many distinct skills probes",
      });
    if (entry) entry.users++;
    else pending.set(key, { input: launch, users: 1 });
    return yield* helpers(key, (client) =>
      Effect.gen(function* () {
        const response = yield* client.request("skills/list", {
          cwds: [input.cwd],
          forceReload: true,
        });
        return parseCodexSkillsListResponse(response, input.cwd);
      }),
    ).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          const current = pending.get(key);
          if (current && --current.users === 0) pending.delete(key);
        }),
      ),
    );
  });
});
