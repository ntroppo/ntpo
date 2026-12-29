import type { ProjectIconColor } from "@ntpo/contracts";
import { projectIconColorClassName } from "../projectIconColors";
import { cn } from "~/lib/utils";

/** Calm dot-tile default badge for projects without a custom icon or favicon. */
export function ProjectDotBadge({
  color,
  className,
}: {
  readonly color: ProjectIconColor;
  readonly className?: string | undefined;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center rounded-sm",
        projectIconColorClassName(color),
        className,
      )}
      style={{
        backgroundColor: "color-mix(in srgb, currentColor 14%, transparent)",
      }}
    >
      <span className="size-1.5 rounded-full bg-current" />
    </span>
  );
}

export function ProjectMonogram({
  text,
  color,
  className,
}: {
  readonly text: string;
  readonly color: ProjectIconColor;
  readonly className?: string | undefined;
}) {
  // Wrap the tile to avoid menu/button SVG margin trimming.
  return (
    <span
      aria-hidden="true"
      className={cn("inline-flex size-4 shrink-0 items-center justify-center", className)}
    >
      <svg
        viewBox="0 0 16 16"
        className={cn(
          "size-full overflow-hidden rounded-[25%] font-sans select-none",
          projectIconColorClassName(color),
        )}
        style={{
          backgroundColor: "color-mix(in srgb, currentColor 14%, transparent)",
        }}
      >
        <text
          x="8"
          y="10.8"
          textAnchor="middle"
          fill="currentColor"
          className="font-sans"
          fontSize={text.length >= 2 ? "7.5" : "8.25"}
          fontWeight="600"
          textLength={text.length >= 2 ? 12.5 : undefined}
          lengthAdjust={text.length >= 2 ? "spacingAndGlyphs" : undefined}
          textRendering="geometricPrecision"
        >
          {text}
        </text>
      </svg>
    </span>
  );
}
