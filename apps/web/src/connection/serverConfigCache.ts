import { EnvironmentId, ServerConfig } from "@ntpo/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

export const SERVER_CONFIG_SCHEMA_VERSION = 2;

const StoredServerConfigJson = Schema.fromJsonString(
  Schema.Struct({
    schemaVersion: Schema.Literal(SERVER_CONFIG_SCHEMA_VERSION),
    environmentId: EnvironmentId,
    config: ServerConfig,
  }),
);
const decodeStoredVersion = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ schemaVersion: Schema.Number })),
);

export const decodeStoredServerConfig = Schema.decodeUnknownEffect(StoredServerConfigJson);
export const encodeStoredServerConfig = Schema.encodeEffect(StoredServerConfigJson);

export const isOlderServerConfig = (raw: string) =>
  Option.exists(
    decodeStoredVersion(raw),
    (stored) => stored.schemaVersion < SERVER_CONFIG_SCHEMA_VERSION,
  );
