import {
  ntpoBotMarkArt,
  type FaceMotion,
  type NtpoBotFaceState,
  type NtpoBotEyeShape,
} from "@ntpo/client-runtime/ntpoBot";
import { useId, useState } from "react";

import { cn } from "~/lib/utils";
import "./botMark.css";

function renderMaskEye(shape: NtpoBotEyeShape, index: number) {
  switch (shape.kind) {
    case "rect":
      return (
        <rect
          key={index}
          data-bot-eye={shape.kind}
          data-bot-mask="cut"
          x={shape.x}
          y={shape.y}
          width={shape.width}
          height={shape.height}
          rx={shape.rx}
        />
      );
    case "circle":
      return (
        <circle
          key={index}
          data-bot-eye={shape.kind}
          data-bot-mask="cut"
          cx={shape.cx}
          cy={shape.cy}
          r={shape.r}
        />
      );
    case "stroke":
      return (
        <path
          key={index}
          data-bot-eye={shape.kind}
          data-bot-mask="cut-stroke"
          d={shape.d}
          strokeWidth={shape.strokeWidth}
          strokeLinecap="round"
        />
      );
  }
}

export function NtpoBotFace({
  state,
  motion = null,
  showBadge = true,
  className,
}: {
  readonly state: NtpoBotFaceState;
  readonly motion?: FaceMotion | null;
  readonly showBadge?: boolean;
  readonly className?: string;
}) {
  const rawMaskId = useId();
  const maskId = `ntpo-bot-mask-${rawMaskId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [firstState] = useState(state);
  const [changed, setChanged] = useState(false);
  if (!changed && state !== firstState) setChanged(true);
  const art = ntpoBotMarkArt(state);
  const motionActive = art.swaying && motion !== null;
  const badgeShown = showBadge && art.badge !== "none";

  const animateCrest = (target: HTMLSpanElement | null) => {
    if (target === null || !art.swaying || motion === null) return;
    const animation = target.animate(
      [
        { transform: "rotate(-6deg)" },
        { transform: "rotate(7deg)" },
        { transform: "rotate(-6deg)" },
      ],
      {
        duration: art.swayDurationMs,
        iterations: Infinity,
        easing: "ease-in-out",
      },
    );
    return () => animation.cancel();
  };

  return (
    <span
      key={state}
      data-face={state}
      data-bot-mark={art.variant}
      data-bot-eyes={art.eyes}
      data-motion-active={motionActive ? "true" : undefined}
      className={cn(
        "relative inline-block",
        art.dimmed && "opacity-65",
        changed &&
          "transition-opacity duration-150 starting:opacity-0 motion-reduce:transition-none",
        className,
      )}
    >
      <svg
        aria-hidden
        viewBox={art.viewBox}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="absolute inset-0 size-full! overflow-visible"
      >
        <defs>
          <mask id={maskId}>
            <rect x="0" y="0" width="32" height="32" data-bot-mask="keep" />
            {art.eyeShapes.map(renderMaskEye)}
            {badgeShown ? (
              <circle
                cx={art.badgeSpec.cx}
                cy={art.badgeSpec.cy}
                r={art.badgeSpec.cutoutRadius}
                data-bot-mask="cut"
              />
            ) : null}
          </mask>
        </defs>
        <g mask={`url(#${maskId})`}>
          <rect
            data-bot-part="head"
            x={art.headRect.x}
            y={art.headRect.y}
            width={art.headRect.width}
            height={art.headRect.height}
            rx={art.headRect.rx}
            fill="currentColor"
          />
        </g>
        {badgeShown && art.badge === "done" ? (
          <g data-bot-part="badge" data-bot-badge="done">
            <circle
              cx={art.badgeSpec.cx}
              cy={art.badgeSpec.cy}
              r={art.badgeSpec.radius}
              style={{ fill: "var(--ntpo-bot-done)" }}
            />
            <path
              data-bot-badge-glyph
              d={art.badgeSpec.checkPath}
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        ) : null}
        {badgeShown && art.badge === "waiting" ? (
          <g data-bot-part="badge" data-bot-badge="waiting">
            <circle
              data-bot-waiting-ring
              cx={art.badgeSpec.cx}
              cy={art.badgeSpec.cy}
              r={art.badgeSpec.waitingRingRadius}
              fill="none"
              strokeWidth={art.badgeSpec.waitingRingStrokeWidth}
              style={{ stroke: "var(--ntpo-bot-wait)" }}
            />
            <circle
              data-bot-waiting-center
              cx={art.badgeSpec.cx}
              cy={art.badgeSpec.cy}
              r={art.badgeSpec.waitingDotRadius}
              style={{ fill: "var(--ntpo-bot-wait)" }}
            />
          </g>
        ) : null}
        {badgeShown && art.badge === "failed" ? (
          <g data-bot-part="badge" data-bot-badge="failed">
            <circle
              cx={art.badgeSpec.cx}
              cy={art.badgeSpec.cy}
              r={art.badgeSpec.radius}
              style={{ fill: "var(--ntpo-bot-fail)" }}
            />
            <path
              data-bot-badge-glyph
              d={art.badgeSpec.failBarPath}
              strokeWidth={1.95}
              strokeLinecap="round"
            />
          </g>
        ) : null}
      </svg>
      <span
        ref={animateCrest}
        data-face-eyes=""
        style={{ transformOrigin: "49.4% 40.6%" }}
        className="absolute inset-0"
      >
        <svg
          aria-hidden
          viewBox={art.viewBox}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="size-full! overflow-visible"
        >
          <path
            data-bot-part="crest"
            d={art.crestPath}
            stroke="currentColor"
            strokeWidth={art.crestStrokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle
            data-bot-part="crest-tip"
            cx={art.crestTip.cx}
            cy={art.crestTip.cy}
            r={art.crestTip.r}
            fill="currentColor"
          />
        </svg>
      </span>
    </span>
  );
}
