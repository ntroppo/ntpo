import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import { McpSchema } from "effect/ai";

type ToolResult = McpSchema.CallToolResult | McpSchema.InputRequired;
type ContentBlock = McpSchema.CallToolResult["content"][number];

export class ForwardedContent extends Context.Service<
  ForwardedContent,
  { readonly add: (blocks: ReadonlyArray<unknown>) => Effect.Effect<void> }
>()("ntpo/mcp/toolkits/agentSurface/forwardedContent") {}

const isCallToolResult = Schema.is(McpSchema.CallToolResult);

export const forwardedContentRegistration = <
  P,
  E,
  R,
  Registration extends {
    readonly tool: McpSchema.Tool;
    readonly handle: (payload: P) => Effect.Effect<ToolResult, E, R>;
  },
>(
  registration: Registration,
): Registration =>
  registration.tool.name !== "ntpo_call"
    ? registration
    : {
        ...registration,
        handle: Effect.fnUntraced(function* (payload: P) {
          const collected = yield* Ref.make<ReadonlyArray<unknown>>([]);
          const result = yield* registration.handle(payload).pipe(
            Effect.provideService(ForwardedContent, {
              add: (blocks) => Ref.update(collected, (current) => [...current, ...blocks]),
            }),
          );
          const blocks = yield* Ref.get(collected);
          if (blocks.length === 0 || !isCallToolResult(result)) return result;
          const { structuredContent, ...withoutStructured } = result;
          return new McpSchema.CallToolResult({
            ...withoutStructured,
            // Codex shows the model only structuredContent when present, which would hide the image.
            ...(blocks.some(
              (block) =>
                typeof block === "object" &&
                block !== null &&
                "type" in block &&
                block.type === "image",
            )
              ? {}
              : { structuredContent }),
            content: [...result.content, ...(blocks as ReadonlyArray<ContentBlock>)],
          });
        }),
      };
