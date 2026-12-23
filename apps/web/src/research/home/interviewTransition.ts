import { flushSync } from "react-dom";

type TransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { readonly finished: Promise<void> };
};

// The home composer and the interview's topic card share the view-transition name
// research-topic, so the browser carries one into the other instead of swapping pages.
export function morphInterview(update: () => void) {
  const doc = document as TransitionDocument;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  if (!doc.startViewTransition || reduced) {
    update();
    return;
  }
  const root = document.documentElement;
  root.dataset.researchInterviewTransition = "true";
  try {
    void doc
      .startViewTransition(() => flushSync(update))
      .finished.catch(() => undefined)
      .finally(() => delete root.dataset.researchInterviewTransition);
  } catch {
    delete root.dataset.researchInterviewTransition;
    update();
  }
}
