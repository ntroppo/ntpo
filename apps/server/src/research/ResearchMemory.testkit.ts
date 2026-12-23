import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { ServerConfig } from "../config.ts";

export const desktopMemoryConfig = Layer.effect(
  ServerConfig,
  Effect.map(ServerConfig, (config) => ({ ...config, mode: "desktop" as const })),
).pipe(
  Layer.provide(ServerConfig.layerTest("/tmp", { prefix: "research-memory-" })),
  Layer.provide(NodeServices.layer),
);
