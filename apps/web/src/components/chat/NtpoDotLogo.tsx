import { LOGO_COLUMNS, LOGO_DOT_SIZES, LOGO_DOT_TONES, LOGO_ROWS } from "./ntpoLogoDots";
import { attachLogoMotion } from "./ntpoLogoMotion";

// One path per size and tone keeps the logo at a handful of elements instead of hundreds of circles.
const LAYERS = LOGO_DOT_TONES.flatMap((opacity, tone) =>
  LOGO_DOT_SIZES.map((size, step) => {
    const level = String(tone * LOGO_DOT_SIZES.length + step + 1);
    const d = LOGO_ROWS.flatMap((row, y) =>
      [...row].flatMap((cell, x) => (cell === level ? [`M${x + 0.5} ${y + 0.5}h0`] : [])),
    ).join("");
    return { level, opacity, size, d };
  }),
).filter(({ d }) => d);

/** The still logo is SVG. A canvas covers it only while the dots move, so an idle screen costs nothing. */
export function NtpoDotLogo({ width }: { readonly width: number }) {
  return (
    <div
      ref={attachLogoMotion}
      data-ntpo-dot-logo
      aria-hidden
      className="relative max-w-full text-foreground"
      style={{ width }}
    >
      <svg
        viewBox={`0 0 ${LOGO_COLUMNS} ${LOGO_ROWS.length}`}
        className="block h-auto w-full"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
      >
        {LAYERS.map(({ level, opacity, size, d }) => (
          <path key={level} d={d} strokeWidth={size} opacity={opacity} />
        ))}
      </svg>
      <canvas hidden className="pointer-events-none absolute" />
    </div>
  );
}
