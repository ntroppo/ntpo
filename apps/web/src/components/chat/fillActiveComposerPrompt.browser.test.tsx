import { expect, it, vi } from "vite-plus/test";

import { act, render } from "../../../test/render";
import { mountEditor } from "../ComposerPromptEditorTiptap.input.test-support";
import { fillActiveComposerPrompt } from "./fillActiveComposerPrompt";

it("appends to the chat editor's draft and focuses it", async () => {
  const onChange = vi.fn();
  await using screen = await mountEditor("초안", true, [], onChange);
  expect(await act(() => fillActiveComposerPrompt(" 다시 측정해 주세요"))).toBe(true);
  await vi.waitFor(() => expect(onChange.mock.lastCall?.[0]).toBe("초안 다시 측정해 주세요"));
  expect(screen.editor.view.hasFocus()).toBe(true);
});

it("reports that there is no composer to fill", async () => {
  await using _screen = await render(
    <div inert>
      <textarea />
    </div>,
  );
  expect(fillActiveComposerPrompt("다시 측정해 주세요")).toBe(false);
});
