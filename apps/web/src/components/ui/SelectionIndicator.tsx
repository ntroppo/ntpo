import { observeResize } from "~/lib/observeResize";

// Follow the actual ARIA selection, including keyboard and controlled updates.
// Layout changes snap in place. Only a new selection in the same row slides.
function followSelection(mark: HTMLSpanElement | null) {
  const group = mark?.parentElement;
  if (!mark || !group) return;
  let previous: HTMLElement | null = null;
  let row = -1;
  const place = () => {
    const selected = group.querySelector<HTMLElement>(
      ":scope > [aria-pressed=true], :scope > [role=tab][aria-selected=true]",
    );
    if (!selected?.offsetWidth) {
      mark.hidden = true;
      previous = null;
      return;
    }
    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = selected;
    // A late font swap can resize labels during the slide. Keep that transition alive.
    if (!previous || row !== offsetTop) {
      mark.removeAttribute("data-slide");
    } else if (previous !== selected) {
      mark.setAttribute("data-slide", "");
    } else if (mark.hasAttribute("data-slide") && !mark.getAnimations().length) {
      mark.removeAttribute("data-slide");
    }
    mark.style.transform = "translateX(" + offsetLeft + "px)";
    mark.style.top = offsetTop + "px";
    mark.style.width = offsetWidth + "px";
    mark.style.height = offsetHeight + "px";
    mark.hidden = false;
    row = offsetTop;
    previous = selected;
  };
  const watchSize = () =>
    observeResize([group, ...Array.from(group.children).filter((child) => child !== mark)], place);
  let stop = watchSize();
  const changes = new MutationObserver((records) => {
    if (records.some((record) => record.type === "childList" && record.target === group)) {
      stop();
      stop = watchSize();
    }
    place();
  });
  changes.observe(group, {
    attributeFilter: ["aria-pressed", "aria-selected"],
    childList: true,
    subtree: true,
  });
  place();
  return () => {
    stop();
    changes.disconnect();
  };
}

export function SelectionIndicator({ kind = "fill" }: { kind?: "fill" | "line" }) {
  return <span ref={followSelection} aria-hidden="true" data-selection-indicator={kind} />;
}
