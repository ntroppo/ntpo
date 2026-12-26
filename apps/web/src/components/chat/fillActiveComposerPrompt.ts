// The chat editor is a contenteditable; the bot chat and research composers are textareas.
const COMPOSER_SELECTORS = [
  "[data-chat-composer-input]",
  '[data-testid="composer-editor"]',
  "textarea",
];

function isUsable(element: HTMLElement): boolean {
  return (
    element.getClientRects().length > 0 &&
    element.closest("[inert], [data-not-a-composer]") === null &&
    element.getAttribute("aria-readonly") !== "true" &&
    !element.matches(":disabled, :read-only")
  );
}

function findComposer(): HTMLElement | undefined {
  for (const selector of COMPOSER_SELECTORS) {
    const match = Array.from(document.querySelectorAll<HTMLElement>(selector)).find(isUsable);
    if (match) return match;
  }
  return undefined;
}

/**
 * Adds the prompt after any text already in the visible composer and focuses it, without sending.
 * Returns false when there is no composer to fill. Inside a chat, prefer the composer handle.
 */
export function fillActiveComposerPrompt(prompt: string): boolean {
  if (typeof document === "undefined" || prompt.length === 0) return false;
  const composer = findComposer();
  if (!composer) return false;
  composer.focus();

  if (composer instanceof HTMLTextAreaElement) {
    const draft = composer.value.trimEnd();
    const next = draft ? `${draft}\n${prompt}` : prompt;
    // React tracks the value through the instance setter, so only the prototype's reaches onChange.
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
      composer,
      next,
    );
    composer.dispatchEvent(new Event("input", { bubbles: true }));
    composer.setSelectionRange(next.length, next.length);
    return true;
  }

  const selection = window.getSelection();
  selection?.selectAllChildren(composer);
  selection?.collapseToEnd();
  return document.execCommand("insertText", false, prompt);
}
