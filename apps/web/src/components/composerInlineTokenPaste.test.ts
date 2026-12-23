import { expect, it } from "vite-plus/test";
import { ComposerContextId, EnvironmentId } from "@ntpo/contracts";
import { CONTEXT_CLIPBOARD_MIMES, NTPO_CONTEXT_LINK_PROTOCOL } from "@ntpo/contracts/legacyT3Names";
import {
  importPastedComposerText,
  readPastedComposerClipboard,
  readPastedComposerContext,
} from "./composerInlineTokenPaste";

const record = {
  version: 1 as const,
  kind: "mention" as const,
  contextId: ComposerContextId.make("ctx"),
  label: "file",
  path: "src/file.ts",
};
const fragment = {
  version: 1 as const,
  source: { environmentId: EnvironmentId.make("source") },
  records: [record],
};
// legacy-name: begin
it.each(CONTEXT_CLIPBOARD_MIMES)("imports context from clipboard MIME %s", (mime) => {
  for (const prefix of ["t3", "ntpo"]) {
    const clipboard = {
      getData: (type: string) =>
        type === "text/plain"
          ? `[file](${prefix}-context://v1/mention/ctx)`
          : type === mime
            ? JSON.stringify(fragment)
            : "",
    };
    expect(readPastedComposerContext(clipboard)).toEqual(fragment);
    expect(
      importPastedComposerText(
        readPastedComposerClipboard(clipboard),
        () => new Map([["ctx", "imported"]]),
      ),
    ).toBe(`[file](${NTPO_CONTEXT_LINK_PROTOCOL}://v1/mention/imported)`);
  }
});
// legacy-name: end

it("imports CRLF and CR clipboard text with LF line breaks", () => {
  const clipboard = { getData: (type: string) => (type === "text/plain" ? "x\r\n\r\ny\rz" : "") };
  expect(importPastedComposerText(readPastedComposerClipboard(clipboard), () => new Map())).toBe(
    "x\n\ny\nz",
  );
});
