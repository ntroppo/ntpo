import type { ProviderInstanceEnvironment } from "@ntpo/contracts";
import * as Schema from "effect/Schema";

/** Model gateways offered as their own choice. OpenCode runs them; each needs only an API key. */
export interface OpenCodeGateway {
  readonly id: "openrouter" | "opengateway";
  readonly label: string;
  readonly keyPlaceholder: string;
}

export const OPEN_CODE_GATEWAYS: ReadonlyArray<OpenCodeGateway> = [
  { id: "openrouter", label: "OpenRouter", keyPlaceholder: "sk-or-…" },
  { id: "opengateway", label: "OpenGateway", keyPlaceholder: "" },
];

const OPEN_GATEWAY_URL = "https://apis.opengateway.ai/v1";

const OpenGatewayModels = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      status: Schema.optional(Schema.String),
      endpoints: Schema.optional(Schema.Array(Schema.String)),
      modalities: Schema.optional(Schema.Struct({ output: Schema.Array(Schema.String) })),
      context_window: Schema.optional(Schema.NullOr(Schema.Number)),
      max_output_tokens: Schema.optional(Schema.NullOr(Schema.Number)),
    }),
  ),
});
const decodeOpenGatewayModels = Schema.decodeUnknownPromise(OpenGatewayModels);

/** OpenCode does not know OpenGateway, so its config has to name every model. */
export function openGatewayModelConfig(models: typeof OpenGatewayModels.Type.data) {
  return Object.fromEntries(
    models.flatMap((model) => {
      const endpoints = model.endpoints ?? ["chat_completions"];
      const chat = endpoints.includes("chat_completions");
      const text = model.modalities?.output.every((kind) => kind === "text") ?? true;
      if ((model.status ?? "active") !== "active" || !text) return [];
      if (!chat && !endpoints.includes("responses")) return [];
      const { context_window: context, max_output_tokens: output } = model;
      return [
        [
          model.id,
          {
            name: model.id,
            ...(context && output ? { limit: { context, output } } : {}),
            // Newer OpenAI models answer only on the Responses API.
            ...(chat ? {} : { provider: { npm: "@ai-sdk/openai" } }),
          },
        ],
      ];
    }),
  );
}

async function openCodeConfig(gateway: OpenCodeGateway["id"]) {
  if (gateway === "openrouter") return { enabled_providers: ["openrouter"] };
  const response = await fetch(`${OPEN_GATEWAY_URL}/models`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`OpenGateway returned ${response.status}.`);
  const { data } = await decodeOpenGatewayModels(await response.json());
  return {
    enabled_providers: ["opengateway"],
    provider: {
      opengateway: {
        npm: "@ai-sdk/openai-compatible",
        name: "OpenGateway",
        env: ["OPENGATEWAY_API_KEY"],
        options: { baseURL: OPEN_GATEWAY_URL },
        models: openGatewayModelConfig(data),
      },
    },
  };
}

/** The variables that point an OpenCode instance at one gateway. Rejects when its models cannot load. */
export async function openCodeGatewayEnvironment(
  gateway: OpenCodeGateway["id"],
  apiKey: string,
): Promise<ProviderInstanceEnvironment> {
  return [
    {
      name: gateway === "openrouter" ? "OPENROUTER_API_KEY" : "OPENGATEWAY_API_KEY",
      value: apiKey,
      sensitive: true,
    },
    {
      name: "OPENCODE_CONFIG_CONTENT",
      value: JSON.stringify(await openCodeConfig(gateway)),
      sensitive: false,
    },
  ];
}
