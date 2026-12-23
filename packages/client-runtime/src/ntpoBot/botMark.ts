import type { NtpoBotFaceState } from "./face.ts";

export const NTPO_BOT_MARK_VIEW_BOX = "0 0 32 32";

export const NTPO_BOT_CREST_PATH =
  "M 16.2 13.4 C 13.8 12.6 13.4 9.8 15.8 8.8 C 19.2 7.4 19.4 2.4 16.4 2.2 C 13.8 2.0 13.4 6.2 15.6 13.0";

export const NTPO_BOT_CREST_STROKE_WIDTH = 2.0;

export const NTPO_BOT_CREST_TIP_CIRCLE = {
  cx: 16.4,
  cy: 2.6,
  r: 1.25,
} as const;

export const NTPO_BOT_HEAD_RECT = {
  x: 6.4,
  y: 12.6,
  width: 19.2,
  height: 14.8,
  rx: 7.3,
} as const;

export const NTPO_BOT_BADGE = {
  cx: 25.8,
  cy: 25.8,
  cutoutRadius: 6.3,
  radius: 5.0,
  waitingRingRadius: 4.2,
  waitingRingStrokeWidth: 2.2,
  waitingDotRadius: 1.45,
  checkPath: "M 23.2 25.9 L 25.0 27.6 L 28.4 24.1",
  failBarPath: "M 23.3 25.8 L 28.3 25.8",
} as const;

export const NTPO_BOT_WAITING_COLOR = {
  dark: "#f59e0b",
  light: "#d97706",
} as const;

export type NtpoBotMarkVariant = "idle" | "working" | "done" | "waiting" | "failed";

export type NtpoBotMarkEyesKind = "idle" | "sleeping" | "done" | "waiting" | "failed";

export type NtpoBotMarkBadgeKind = "none" | "done" | "waiting" | "failed";

export type NtpoBotMarkTone = "default" | "success" | "warning" | "destructive";

export interface NtpoBotEyeRect {
  readonly kind: "rect";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rx: number;
}

export interface NtpoBotEyeCircle {
  readonly kind: "circle";
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
}

export interface NtpoBotEyeStroke {
  readonly kind: "stroke";
  readonly d: string;
  readonly strokeWidth: number;
}

export type NtpoBotEyeShape = NtpoBotEyeRect | NtpoBotEyeCircle | NtpoBotEyeStroke;

export const NTPO_BOT_EYES_BY_KIND: Record<NtpoBotMarkEyesKind, ReadonlyArray<NtpoBotEyeShape>> = {
  idle: [
    { kind: "rect", x: 11.1, y: 17.7, width: 3.0, height: 4.6, rx: 1.5 },
    { kind: "rect", x: 17.9, y: 17.7, width: 3.0, height: 4.6, rx: 1.5 },
  ],
  sleeping: [
    { kind: "stroke", d: "M 10.8 20.3 Q 12.6 21.5 14.4 20.3", strokeWidth: 1.8 },
    { kind: "stroke", d: "M 17.6 20.3 Q 19.4 21.5 21.2 20.3", strokeWidth: 1.8 },
  ],
  done: [
    { kind: "stroke", d: "M 10.7 20.9 Q 12.6 18.3 14.5 20.9", strokeWidth: 1.9 },
    { kind: "stroke", d: "M 17.5 20.9 Q 19.4 18.3 21.3 20.9", strokeWidth: 1.9 },
  ],
  waiting: [
    { kind: "circle", cx: 13.0, cy: 19.2, r: 1.85 },
    { kind: "circle", cx: 19.8, cy: 19.2, r: 1.85 },
  ],
  failed: [
    {
      kind: "stroke",
      d: "M 11.1 18.5 L 14.1 21.5 M 14.1 18.5 L 11.1 21.5",
      strokeWidth: 1.75,
    },
    {
      kind: "stroke",
      d: "M 17.9 18.5 L 20.9 21.5 M 20.9 18.5 L 17.9 21.5",
      strokeWidth: 1.75,
    },
  ],
};

export interface NtpoBotMarkArt {
  readonly variant: NtpoBotMarkVariant;
  readonly viewBox: string;
  readonly crestPath: string;
  readonly crestStrokeWidth: number;
  readonly crestTip: { readonly cx: number; readonly cy: number; readonly r: number };
  readonly headRect: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly rx: number;
  };
  readonly eyes: NtpoBotMarkEyesKind;
  readonly eyeShapes: ReadonlyArray<NtpoBotEyeShape>;
  readonly badge: NtpoBotMarkBadgeKind;
  readonly badgeSpec: typeof NTPO_BOT_BADGE;
  readonly dimmed: boolean;
  readonly tone: NtpoBotMarkTone;
  readonly swaying: boolean;
  readonly swayDurationMs: number;
  readonly animated: boolean;
}

const MARK_VARIANT_BY_STATE: Record<NtpoBotFaceState, NtpoBotMarkVariant> = {
  idle: "idle",
  sleeping: "idle",
  reading: "working",
  working: "working",
  finished: "done",
  waiting: "waiting",
  failed: "failed",
};

const MARK_EYES_BY_STATE: Record<NtpoBotFaceState, NtpoBotMarkEyesKind> = {
  idle: "idle",
  sleeping: "sleeping",
  reading: "idle",
  working: "idle",
  finished: "done",
  waiting: "waiting",
  failed: "failed",
};

const MARK_BADGE_BY_STATE: Record<NtpoBotFaceState, NtpoBotMarkBadgeKind> = {
  idle: "none",
  sleeping: "none",
  reading: "none",
  working: "none",
  finished: "done",
  waiting: "waiting",
  failed: "failed",
};

export function ntpoBotMarkArt(state: NtpoBotFaceState): NtpoBotMarkArt {
  const variant = MARK_VARIANT_BY_STATE[state];
  const eyes = MARK_EYES_BY_STATE[state];
  const badge = MARK_BADGE_BY_STATE[state];
  const swaying = variant === "working";
  return {
    variant,
    viewBox: NTPO_BOT_MARK_VIEW_BOX,
    crestPath: NTPO_BOT_CREST_PATH,
    crestStrokeWidth: NTPO_BOT_CREST_STROKE_WIDTH,
    crestTip: NTPO_BOT_CREST_TIP_CIRCLE,
    headRect: NTPO_BOT_HEAD_RECT,
    eyes,
    eyeShapes: NTPO_BOT_EYES_BY_KIND[eyes],
    badge,
    badgeSpec: NTPO_BOT_BADGE,
    dimmed: state === "sleeping",
    tone:
      variant === "done"
        ? "success"
        : variant === "waiting"
          ? "warning"
          : variant === "failed"
            ? "destructive"
            : "default",
    swaying,
    swayDurationMs: state === "reading" ? 2300 : 1250,
    animated: swaying,
  };
}
