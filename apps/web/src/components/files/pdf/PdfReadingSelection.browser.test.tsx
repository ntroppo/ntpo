import "~/index.css";
import { EnvironmentId, ThreadId } from "@ntpo/contracts";
import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../../test/render";
import { researchLocaleScope } from "~/research/harness.testkit";
import { captureBoard } from "~/research/shell/researchBoard.testkit";
import PdfFilePreview from "./PdfFilePreview";
import fixture from "./fixtures/mixed.pdf?url";

it.each([760, 360])("keeps native PDF selection and copying in place at %i px", async (width) => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(width, 540);
  const threadRef = scopeThreadRef(EnvironmentId.make("pdf-reader"), ThreadId.make("reading"));
  await using screen = await render(
    <div style={{ display: "flex", height: 540, width }}>
      <PdfFilePreview src={fixture} threadRef={threadRef} title="Mixed page sizes" />
    </div>,
  );
  const first = () => screen.container.querySelector<HTMLElement>(".textLayer span");
  await expect.poll(() => first()?.textContent, { timeout: 5000 }).toBeTruthy();
  await captureBoard("pdf-reading-" + width);
  const passage = first()!;
  const rect = passage.getBoundingClientRect();
  const start = { x: 1, y: rect.height / 2 };
  const layer = passage.closest<HTMLElement>(".textLayer")!;
  const bounds = layer.getBoundingClientRect();
  const end = { x: rect.right - bounds.left + 2, y: rect.top - bounds.top + rect.height / 2 };
  const selected = () => window.getSelection()?.toString();
  const verifySelection = () => {
    expect(selected()).toBe(passage.textContent);
    expect(screen.getByRole("button", { name: "AI에게 묻기" }).query()).toBeNull();
    expect(screen.getByRole("button", { name: "선택 해제" }).query()).toBeNull();
    expect(first()).toBe(passage);
    expect(passage.getBoundingClientRect().toJSON()).toEqual(rect.toJSON());
  };

  await userEvent.dragAndDrop(passage, layer, { sourcePosition: start, targetPosition: end });
  verifySelection();
  await captureBoard("pdf-selection-" + width);

  // Observe the native copy event without replacing the system clipboard.
  const copied: (string | undefined)[] = [];
  const onCopy = (event: ClipboardEvent) => {
    if (!event.defaultPrevented) copied.push(selected());
    event.preventDefault();
  };
  document.addEventListener("copy", onCopy);
  try {
    await userEvent.keyboard("{ControlOrMeta>}c{/ControlOrMeta}");
    expect(copied).toEqual([passage.textContent]);
  } finally {
    document.removeEventListener("copy", onCopy);
  }

  await userEvent.keyboard("{Shift>}{ArrowLeft}{/Shift}");
  expect(selected()).toBe(passage.textContent?.slice(0, -1));
  await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
  verifySelection();
});
