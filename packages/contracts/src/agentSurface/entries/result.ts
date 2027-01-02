import { entry } from "../entry.ts";

const common = {
  resource: "result",
  toolkit: "agentSurface",
  effect: "read",
  hostRoutable: false,
  requires: "either",
  dryRun: "unsupported",
  humanSteps: [],
  annotations: { idempotentHint: true, openWorldHint: false },
} as const;

const retention =
  "Use resultHandle from a truncated response in the same session on this server. Results expire after 10 minutes and may be evicted sooner.";

export const resultEntries = {
  "result.read": entry({
    ...common,
    verb: "read",
    name: "ntpo_result_read",
    summary: "Page through a temporary result or one JSON field.",
    description:
      "Read text from a truncated response by handle. Use a dot path to select a JSON field or array item. Pass nextOffset as offset with the same path for the next page.",
    guide:
      retention +
      " Offsets count UTF-8 bytes. Selected strings are returned as text and other values as JSON.",
    examples: [{ title: "Read the first row", args: { handle: "<resultHandle>", path: "rows.0" } }],
  }),
  "result.grep": entry({
    ...common,
    verb: "grep",
    name: "ntpo_result_grep",
    summary: "Find literal text in a temporary result.",
    description:
      "Search a truncated response by handle for case-sensitive, literal text. Each match includes its UTF-8 byte offset and an excerpt. Use result.read at that offset to read more.",
    guide:
      retention + " Search covers the original text or serialized JSON. Matches do not overlap.",
    examples: [{ title: "Find an error", args: { handle: "<resultHandle>", pattern: "error" } }],
  }),
} as const;
