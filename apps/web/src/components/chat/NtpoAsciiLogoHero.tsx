import { type PointerEvent, useState } from "react";

import { NTPO_ASCII_DEFAULT_LIGHT, renderNtpoAsciiLogoFrame } from "./ntpoAsciiLogo";

const DEFAULT_FRAME = renderNtpoAsciiLogoFrame().join("\n");

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Compact 2.5D ASCII rendition of the official ntpo mark.
 * Uses 0% idle CPU (no timers or RAF loops) and only shifts lighting on pointer hover.
 */
export function NtpoAsciiLogoHero() {
  const [light, setLight] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const frame =
    light === null ? DEFAULT_FRAME : renderNtpoAsciiLogoFrame(light.x, light.y).join("\n");

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (prefersReducedMotion()) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    setLight({
      x: NTPO_ASCII_DEFAULT_LIGHT.x + nx * 0.65,
      y: NTPO_ASCII_DEFAULT_LIGHT.y + ny * 0.55,
    });
  };

  return (
    <div
      data-ntpo-ascii-logo-stage
      onPointerMove={handlePointerMove}
      onPointerLeave={() => setLight(null)}
      className="flex cursor-default items-center justify-center px-3 py-1"
    >
      <pre
        data-ntpo-ascii-logo
        aria-hidden="true"
        className="select-none whitespace-pre font-mono text-foreground/80 transition-colors duration-200"
        style={{
          fontSize: "0.32rem",
          lineHeight: "0.42rem",
          letterSpacing: "0.01em",
        }}
      >
        {frame}
      </pre>
    </div>
  );
}
