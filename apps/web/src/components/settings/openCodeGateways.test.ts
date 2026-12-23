import { expect, it } from "vite-plus/test";

import { openGatewayModelConfig } from "./openCodeGateways";

it("lists only the active text models OpenCode can call", () => {
  const text = { output: ["text"] };
  expect(
    openGatewayModelConfig([
      {
        id: "a/chat",
        status: "active",
        endpoints: ["chat_completions", "responses"],
        modalities: text,
        context_window: 1000,
        max_output_tokens: 100,
      },
      { id: "a/responses", status: "active", endpoints: ["responses"], modalities: text },
      { id: "a/retired", status: "retired", endpoints: ["chat_completions"], modalities: text },
      { id: "a/image", status: "active", endpoints: ["images_generations"] },
      {
        id: "a/draws",
        status: "active",
        endpoints: ["chat_completions"],
        modalities: { output: ["text", "image"] },
      },
      {
        id: "a/listens",
        status: "active",
        endpoints: ["audio_transcriptions"],
        modalities: text,
      },
    ]),
  ).toEqual({
    "a/chat": { name: "a/chat", limit: { context: 1000, output: 100 } },
    "a/responses": { name: "a/responses", provider: { npm: "@ai-sdk/openai" } },
  });
});
