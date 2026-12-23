import type { SVGProps } from "react";
import {
  NTPO_MARK_VIEWBOX,
  NTPO_MARK_INK_PATH,
  NTPO_MARK_JOIN_CIRCLE,
  NTPO_MARK_STEM_BOTTOM_PATH,
  NTPO_MARK_STEM_OPACITY,
  NTPO_MARK_STEM_TOP_PATH,
  NTPO_SMALL_MARK_STROKES,
} from "@ntpo/shared/ntpoMark";

interface NtpoWordmarkProps extends SVGProps<SVGSVGElement> {
  /** "small" draws the stroked mark that stays legible at icon sizes (about 16px). */
  readonly detail?: "full" | "small";
}

export function NtpoWordmark({ detail = "full", ...props }: NtpoWordmarkProps) {
  if (detail === "small") {
    const strokes = NTPO_SMALL_MARK_STROKES.small;
    return (
      <svg {...props} viewBox={NTPO_MARK_VIEWBOX} fill="none" xmlns="http://www.w3.org/2000/svg">
        {strokes.stems.map((d) => (
          <path
            key={d}
            d={d}
            stroke="currentColor"
            strokeOpacity={NTPO_MARK_STEM_OPACITY}
            strokeWidth={strokes.stemWidth}
            strokeLinecap="round"
          />
        ))}
        <path
          d={strokes.sweep}
          stroke="currentColor"
          strokeWidth={strokes.sweepWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={strokes.crest}
          stroke="currentColor"
          strokeWidth={strokes.crestWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg {...props} viewBox={NTPO_MARK_VIEWBOX} fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d={NTPO_MARK_STEM_TOP_PATH} fill="currentColor" fillOpacity={NTPO_MARK_STEM_OPACITY} />
      <path
        d={NTPO_MARK_STEM_BOTTOM_PATH}
        fill="currentColor"
        fillOpacity={NTPO_MARK_STEM_OPACITY}
      />
      <path d={NTPO_MARK_INK_PATH} fill="currentColor" />
      <circle
        cx={NTPO_MARK_JOIN_CIRCLE.cx}
        cy={NTPO_MARK_JOIN_CIRCLE.cy}
        r={NTPO_MARK_JOIN_CIRCLE.r}
        fill="currentColor"
      />
    </svg>
  );
}
