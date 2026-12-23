import { botToolsNarrowed } from "./channelBotTools.ts";
import {
  BotId,
  BotProfile,
  ChannelBotRef,
  ChannelGatewayError,
  type ChannelUpdateBotInput,
  MAIN_BOT_ID,
  type ModelSelection,
} from "@ntpo/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import type { ChannelConnectionOwner } from "./ChannelIngressContext.ts";
import { botProfileKey, memberBotKey } from "./channelBotLedger.ts";

const MainRecord = Schema.Struct({
  botId: BotProfile.fields.botId,
  role: Schema.Literal("main"),
  name: BotProfile.fields.name,
  avatar: BotProfile.fields.avatar,
  purpose: BotProfile.fields.purpose,
  instructions: BotProfile.fields.instructions,
  tools: BotProfile.fields.tools,
  defaultModelSelection: BotProfile.fields.defaultModelSelection,
  defaultProjectId: BotProfile.fields.defaultProjectId,
  createdAt: BotProfile.fields.createdAt,
  updatedAt: BotProfile.fields.updatedAt,
});

const Lifecycle = Schema.Struct({
  pending: Schema.Literals(["archive", "unarchive"]),
  at: Schema.String,
});

const MemberRecord = Schema.Struct({
  ...BotProfile.fields,
  role: Schema.Literal("member"),
  lifecycle: Schema.optionalKey(Lifecycle),
});
export type MemberRecord = typeof MemberRecord.Type;
const ProfileRecord = Schema.Union([MainRecord, MemberRecord]);
type ProfileRecord = typeof ProfileRecord.Type;
const decodeProfile = Schema.decodeUnknownSync(Schema.fromJsonString(ProfileRecord));
export const encodeProfile = Schema.encodeSync(Schema.fromJsonString(ProfileRecord));
const decodeBot = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ bot: ChannelBotRef })),
);

export interface BotIdentity {
  readonly name: string;
  readonly purpose: string;
  readonly instructions?: string;
  readonly tools?: BotProfile["tools"];
}
export const DEFAULT_BOT_DISPLAY_NAME = "ntpo bot";
export const DEFAULT_BOT_IDENTITY: BotIdentity = { name: "NTPO Bot", purpose: "" };

type ProfileOwner = Pick<ChannelConnectionOwner, "ownerId">;

export class ChannelBotProfiles extends Context.Service<
  ChannelBotProfiles,
  {
    readonly list: (
      owner: ProfileOwner,
      options?: { readonly includeDeleted?: boolean | undefined },
    ) => Effect.Effect<ReadonlyArray<BotProfile>, ChannelGatewayError>;
    readonly update: (
      input: ChannelUpdateBotInput,
      owner: ProfileOwner,
    ) => Effect.Effect<BotProfile, ChannelGatewayError>;

    readonly updateWithChanges: (
      input: ChannelUpdateBotInput,
      owner: ProfileOwner,
    ) => Effect.Effect<
      {
        readonly bot: BotProfile;
        readonly changed: ReadonlyArray<"name" | "purpose">;
        readonly toolsNarrowed: boolean;
      },
      ChannelGatewayError
    >;

    readonly identity: (
      ownerId: string,
      botId: BotId,
    ) => Effect.Effect<BotIdentity, ChannelGatewayError>;

    readonly modelFor: (
      ownerId: string,
      botId: BotId,
    ) => Effect.Effect<ModelSelection | null, ChannelGatewayError>;
  }
>()("ntpo/channels/ChannelBotProfiles") {}

const keyPrefix = (ownerId: string) => "bot-profile:" + encodeURIComponent(ownerId) + ":";

const checkedProfile = (prefix: string, key: string, json: string) => {
  const profile = decodeProfile(json);
  if (
    key !== prefix + encodeURIComponent(profile.botId) ||
    (profile.role === "main") !== (profile.botId === MAIN_BOT_ID)
  ) {
    throw new Error("Invalid bot profile key or role");
  }
  return profile;
};

export const memberProfile = ({ lifecycle: _lifecycle, ...profile }: MemberRecord): BotProfile =>
  profile;

export const readProfileRecord = (sql: SqlClient.SqlClient, ownerId: string, botId: string) =>
  sql<{ readonly value_json: string }>`
    SELECT value_json FROM channel_runtime_state WHERE key = ${botProfileKey(ownerId, botId)}`.pipe(
    Effect.flatMap((rows) =>
      Effect.try(() =>
        rows[0] === undefined
          ? undefined
          : checkedProfile(keyPrefix(ownerId), botProfileKey(ownerId, botId), rows[0].value_json),
      ),
    ),
  );

export const normalizeBotName = (name: string) =>
  name
    .trim()
    .replace(/[ \t]+/g, " ")
    .normalize("NFC")
    .toLowerCase();

const MAX_PROFILE_ROWS = 501;

export const readStoredBotProfiles = Effect.fn("ChannelBotProfiles.readStored")(function* (
  sql: SqlClient.SqlClient,
  ownerId: string,
) {
  const prefix = keyPrefix(ownerId);
  const rows = yield* sql<{ readonly key: string; readonly value_json: string }>`
    SELECT key, value_json FROM channel_runtime_state
    WHERE key >= ${prefix} AND key < ${prefix.slice(0, -1) + ";"}
    LIMIT ${MAX_PROFILE_ROWS}`;
  return yield* Effect.try(() =>
    rows.map((row) => checkedProfile(prefix, row.key, row.value_json)),
  );
});

export const assertBotNameAvailable = Effect.fn("ChannelBotProfiles.assertNameAvailable")(
  function* (sql: SqlClient.SqlClient, ownerId: string, name: string, except?: BotId) {
    const profiles = yield* readStoredBotProfiles(sql, ownerId);
    const normalized = normalizeBotName(name);
    const conflict = profiles.find(
      (profile) =>
        profile.botId !== except &&
        (profile.role === "main" || profile.state !== "deleted") &&
        normalizeBotName(profile.name) === normalized,
    );
    const implicitMain =
      except !== MAIN_BOT_ID &&
      !profiles.some((profile) => profile.role === "main") &&
      normalized === normalizeBotName(DEFAULT_BOT_IDENTITY.name);
    const conflictingBotName =
      conflict?.name ?? (implicitMain ? DEFAULT_BOT_DISPLAY_NAME : undefined);
    if (conflictingBotName !== undefined)
      return yield* new ChannelGatewayError({ reason: "invalid_input", conflictingBotName });
  },
);

const isGatewayError = Schema.is(ChannelGatewayError);

const withColor = <T extends { readonly color?: string }>(
  profile: T,
  color: string | null | undefined,
): T => {
  if (color === undefined) return profile;
  if (color !== null) return { ...profile, color };
  const { color: _cleared, ...rest } = profile;
  return rest as T;
};
const persistenceFailed = Effect.mapError((cause: unknown) =>
  isGatewayError(cause) ? cause : new ChannelGatewayError({ reason: "persistence_failed" }),
);

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const readProfiles = Effect.fn("ChannelBotProfiles.readProfiles")(function* (
    ownerId: string,
    now: string,
  ) {
    const prefix = keyPrefix(ownerId);
    const mainKey = prefix + encodeURIComponent(MAIN_BOT_ID);
    const botKey = "bot:" + ownerId;
    const rows = yield* sql<{ readonly key: string; readonly value_json: string }>`
        SELECT key, value_json FROM channel_runtime_state
        WHERE key = ${botKey} OR (key >= ${prefix} AND key < ${prefix.slice(0, -1) + ";"})
      `;
    const botRow = rows.find((row) => row.key === botKey);
    const decoded = yield* Effect.try(() => ({
      bot: botRow === undefined ? undefined : decodeBot(botRow.value_json).bot,
      profiles: rows
        .filter((row) => row.key !== botKey)
        .map((row) => checkedProfile(prefix, row.key, row.value_json)),
    }));
    let main = decoded.profiles.find((profile) => profile.role === "main");
    if (decoded.bot !== undefined && main === undefined) {
      main = {
        botId: BotId.make(MAIN_BOT_ID),
        role: "main",
        name: DEFAULT_BOT_IDENTITY.name,
        avatar: null,
        purpose: DEFAULT_BOT_IDENTITY.purpose,
        defaultModelSelection: null,
        defaultProjectId: null,
        createdAt: now,
        updatedAt: now,
      };
      yield* sql`INSERT INTO channel_runtime_state (key, value_json, updated_at)
          VALUES (${mainKey}, ${encodeProfile(main)}, ${now}) ON CONFLICT (key) DO NOTHING`;

      const stored = yield* sql<{ readonly value_json: string }>`
          SELECT value_json FROM channel_runtime_state WHERE key = ${mainKey}`;
      const adopted = stored[0] === undefined ? undefined : decodeProfile(stored[0].value_json);
      if (adopted?.role === "main") main = adopted;
    }
    const members = decoded.profiles
      .filter((profile) => profile.role === "member")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    const refPrefix = memberBotKey(ownerId, "");
    const refRows =
      members.length === 0
        ? []
        : yield* sql<{ readonly key: string }>`
            SELECT key FROM channel_runtime_state
            WHERE key >= ${refPrefix} AND key < ${refPrefix.slice(0, -1) + ";"}`;
    const launched = new Set(refRows.map((row) => row.key));
    const listedMembers = members
      .filter((member) => launched.has(memberBotKey(ownerId, member.botId)))
      .map(memberProfile);
    const bots: ReadonlyArray<BotProfile> =
      decoded.bot === undefined || main === undefined
        ? listedMembers
        : [
            {
              ...main,
              environmentId: decoded.bot.environmentId,
              sessionThreadId: decoded.bot.threadId,
            },
            ...listedMembers,
          ];
    return { prefix, bots, records: main === undefined ? members : [main, ...members] };
  });

  const list = Effect.fn("ChannelBotProfiles.list")(function* (
    owner: ProfileOwner,
    options: { readonly includeDeleted?: boolean | undefined } = {},
  ) {
    const now = DateTime.formatIso(yield* DateTime.now);
    return yield* sql.withTransaction(readProfiles(owner.ownerId, now)).pipe(
      Effect.map(({ bots }) =>
        options.includeDeleted === true ? bots : bots.filter((bot) => bot.state !== "deleted"),
      ),
      Effect.tapError((cause) => Effect.logWarning("ntpo bot profiles read failed", { cause })),
      persistenceFailed,
    );
  });

  const updateWithChanges = Effect.fn("ChannelBotProfiles.update")(function* (
    input: ChannelUpdateBotInput,
    owner: ProfileOwner,
  ) {
    const now = DateTime.formatIso(yield* DateTime.now);
    return yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const { prefix, bots, records } = yield* readProfiles(owner.ownerId, now);
          const listed = bots.find((bot) => bot.botId === input.botId);
          const record = records.find((profile) => profile.botId === input.botId);
          if (listed === undefined || record === undefined || listed.state === "deleted") {
            return yield* new ChannelGatewayError({ reason: "not_found" });
          }

          if (
            record.role === "main" &&
            (input.defaultModelSelection !== undefined || (input.color ?? null) !== null)
          ) {
            return yield* new ChannelGatewayError({ reason: "invalid_input" });
          }
          if (input.name !== undefined && input.name !== record.name) {
            yield* assertBotNameAvailable(sql, owner.ownerId, input.name, input.botId);
          }
          const changes = {
            ...(input.name === undefined ? {} : { name: input.name }),
            ...(input.avatar === undefined ? {} : { avatar: input.avatar }),
            ...(input.purpose === undefined ? {} : { purpose: input.purpose }),
            ...(input.tools === undefined ? {} : { tools: input.tools }),
            ...(input.instructions === undefined ? {} : { instructions: input.instructions }),
            ...(input.defaultModelSelection === undefined
              ? {}
              : { defaultModelSelection: input.defaultModelSelection }),
            updatedAt: now,
          };
          const next: ProfileRecord =
            record.role === "member"
              ? withColor({ ...record, ...changes }, input.color)
              : { ...record, ...changes };
          yield* sql`UPDATE channel_runtime_state
            SET value_json = ${encodeProfile(next)}, updated_at = ${now}
            WHERE key = ${prefix + encodeURIComponent(input.botId)}`;
          const changed = (["name", "purpose"] as const).filter(
            (field) => input[field] !== undefined && input[field] !== record[field],
          );
          return {
            bot: withColor({ ...listed, ...changes }, input.color),
            changed,
            toolsNarrowed: input.tools !== undefined && botToolsNarrowed(record.tools, input.tools),
          };
        }),
      )
      .pipe(
        Effect.tapError((cause) =>
          isGatewayError(cause)
            ? Effect.void
            : Effect.logWarning("ntpo bot profile update failed", { cause }),
        ),
        persistenceFailed,
      );
  });
  const update: ChannelBotProfiles["Service"]["update"] = (input, owner) =>
    updateWithChanges(input, owner).pipe(Effect.map(({ bot }) => bot));

  const identity = Effect.fn("ChannelBotProfiles.identity")(function* (
    ownerId: string,
    botId: BotId,
  ) {
    return yield* readProfileRecord(sql, ownerId, botId).pipe(
      Effect.flatMap((profile) =>
        profile !== undefined
          ? Effect.succeed({
              name: profile.name,
              purpose: profile.purpose,
              ...(profile.tools === undefined ? {} : { tools: profile.tools }),
              ...(profile.instructions === undefined ? {} : { instructions: profile.instructions }),
            })
          : botId === MAIN_BOT_ID
            ? Effect.succeed(DEFAULT_BOT_IDENTITY)
            : Effect.fail(new ChannelGatewayError({ reason: "not_found" })),
      ),
      Effect.tapError((cause) => Effect.logWarning("ntpo bot identity read failed", { cause })),
      persistenceFailed,
    );
  });

  const modelFor = Effect.fn("ChannelBotProfiles.modelFor")(function* (
    ownerId: string,
    botId: BotId,
  ) {
    if (botId === MAIN_BOT_ID) return null;
    return yield* readProfileRecord(sql, ownerId, botId).pipe(
      Effect.map((profile) => profile?.defaultModelSelection ?? null),
      Effect.tapError((cause) => Effect.logWarning("ntpo bot model read failed", { cause })),
      persistenceFailed,
    );
  });

  return ChannelBotProfiles.of({ list, update, updateWithChanges, identity, modelFor });
});
export const layer = Layer.effect(ChannelBotProfiles, make);
