import { tr } from "./translations";

// Only plain text nodes and local markup. Unsupported syntax remains visible in the document.
export function ReadingFigures({ text }: { text: string }) {
  const diagrams = [
    ...text.matchAll(
      /^```mermaid\s*\n(?:flowchart|graph) +(LR|TD|TB)\s*\n([\s\S]{1,2000}?)^```/gmu,
    ),
  ].slice(0, 10);
  if (!diagrams.length) return null;
  return (
    <section aria-label={tr("도식과 수식")}>
      {diagrams.map((m) => {
        const edges = m[2]
          ?.trim()
          .split(/\r?\n/u)
          .map((s) => s.trim().match(/^([\p{L}\d_ .-]{1,40}?)\s*-->\s*([\p{L}\d_ .-]{1,40});?$/u));
        if (!edges?.length || edges.length > 20 || edges.some((x) => !x)) return null;
        return (
          <figure
            key={m.index}
            data-review="diagram"
            className="my-4 grid gap-2 border-t border-border/70 pt-4"
          >
            {edges.map(
              (edge, i) =>
                edge && (
                  <div
                    className={m[1] === "LR" ? "flex items-center gap-2" : "grid gap-2"}
                    key={edge[0] + String(i)}
                  >
                    <span>{edge[1]}</span>
                    {m[1] === "LR" ? "→" : "↓"}
                    <span>{edge[2]}</span>
                  </div>
                ),
            )}
          </figure>
        );
      })}
    </section>
  );
}
