import { botPictureKey, useBotPicture } from "./BotPicture";
import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import {
  FACE_MOTION_RANK,
  ntpoBotAvatarEmoji,
  ntpoBotAvatarSignal,
  ntpoBotFaceSpoken,
  ntpoBotWaitingDot,
  type NtpoBotAccent,
  type NtpoBotAvatarSignal,
  type NtpoBotFaceState,
  type NtpoBotRowStatus,
} from "@ntpo/client-runtime/ntpoBot";
import type { ScopedThreadRef } from "@ntpo/contracts";

import { useGlobalAgentStore } from "~/globalAgentStore";
import { cn } from "~/lib/utils";
import { useThreadShell } from "~/state/entities";

import { NtpoBotFace } from "./NtpoBotFace";
import { useNtpoBotEnabled } from "./useNtpoBotSession";
import { useNtpoBotFaceMotion, useNtpoBotSessionFace } from "./useNtpoBotFace";
import { useNtpoBotComputerReadable } from "./useNtpoBotComputerReadable";
import { useNtpoBotWaitingCount } from "./useNtpoBotWaitingCount";

const CIRCLE = { sm: "size-5", md: "size-7", lg: "size-12", xl: "size-18" } as const;
const HEAD = { sm: "size-4.5", md: "size-6", lg: "size-10", xl: "size-15" } as const;
const EMOJI = {
  sm: "text-[0.6875rem]",
  md: "text-sm",
  lg: "text-2xl",
  xl: "text-4xl",
} as const;
const CIRCLE_PX = { sm: 20, md: 28, lg: 48, xl: 72 } as const;
const SURFACE = {
  screen: { fill: "bg-background", dotRing: "border-background" },
  sidebar: {
    fill: "bg-sidebar group-hover/bot-row:bg-sidebar-row-hover group-data-[active=true]/bot-row:bg-sidebar-row-selected group-active/bot-row:bg-sidebar-row-active",
    dotRing:
      "border-sidebar group-hover/bot-row:border-sidebar-row-hover group-data-[active=true]/bot-row:border-sidebar-row-selected group-active/bot-row:border-sidebar-row-active",
  },
  popover: { fill: "bg-popover", dotRing: "border-popover" },
  chip: { fill: "bg-(--ntpo-name-avatar-surface)", dotRing: "border-(--ntpo-name-avatar-surface)" },
  rail: {
    fill: "bg-background group-hover/rail:bg-accent group-aria-[current=page]/rail:bg-accent",
    dotRing:
      "border-background group-hover/rail:border-accent group-aria-[current=page]/rail:border-accent",
  },
} as const;
export type NtpoBotAvatarSurface = keyof typeof SURFACE;
const RING: Record<NonNullable<NtpoBotAvatarSignal["ring"]>, string> = {
  active: "border-primary",
  failed: "border-destructive",
  finished: "border-success-foreground",
};

export function NtpoBotAvatar({
  photoKey,
  size = "md",
  state,
  motion,
  emoji = null,
  accent = null,
  spokenCount = 0,
  surface = "screen",
  className,
}: {
  readonly photoKey?: string | undefined;
  readonly size?: keyof typeof CIRCLE | undefined;
  readonly state?: NtpoBotFaceState | undefined;
  readonly motion?: { readonly rank: number; readonly since: number | null } | undefined;
  readonly emoji?: string | null | undefined;
  readonly accent?: NtpoBotAccent | null | undefined;
  readonly spokenCount?: number | undefined;
  readonly surface?: NtpoBotAvatarSurface | undefined;
  readonly className?: string;
}) {
  const label = state === undefined ? null : ntpoBotFaceSpoken(state, spokenCount);
  const photo = useBotPicture(photoKey);
  const picture = photo ?? ntpoBotAvatarEmoji(emoji);
  const signal = state === undefined ? null : ntpoBotAvatarSignal(state, picture !== null);
  const fill = picture !== null ? accent : null;
  const dimCircle = signal?.dimmed === true && fill !== null;
  const parted = fill !== null && signal?.ring != null;
  const place = SURFACE[surface];
  const dot =
    picture !== null && signal?.waitingDot === true ? ntpoBotWaitingDot(CIRCLE_PX[size]) : null;
  const { watch, motion: eyeMotion } = useNtpoBotFaceMotion(
    picture === null ? state : undefined,
    picture === null ? motion : undefined,
  );
  return (
    <span
      ref={watch}
      {...(label === null ? { "aria-hidden": true } : { role: "img", "aria-label": label })}
      style={
        fill === null
          ? undefined
          : {
              ...(parted ? {} : { backgroundColor: fill.background }),
              color: fill.foreground,
            }
      }
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-full border border-ntpo-avatar-border bg-ntpo-avatar text-ntpo-avatar-foreground",
        fill !== null && !parted && "border-transparent",
        parted && place.fill,
        dimCircle && "opacity-60",
        signal?.ring && RING[signal.ring],
        CIRCLE[size],
        className,
      )}
    >
      {parted && fill !== null ? (
        <span
          aria-hidden
          data-ntpo-avatar-fill
          className="absolute inset-px rounded-full"
          style={{ backgroundColor: fill.background }}
        />
      ) : null}
      {photo ? (
        <img
          src={photo}
          alt=""
          className={cn(
            "relative size-full rounded-full object-cover",
            signal?.dimmed && !dimCircle && "opacity-50",
          )}
        />
      ) : picture !== null ? (
        <span
          aria-hidden
          className={cn(
            "relative leading-none select-none",
            EMOJI[size],
            signal?.dimmed && !dimCircle && "opacity-50",
          )}
        >
          {picture}
        </span>
      ) : (
        <NtpoBotFace state={state ?? "idle"} motion={eyeMotion} className={HEAD[size]} />
      )}
      {dot !== null ? (
        <span
          data-ntpo-waiting-dot
          aria-hidden
          style={{
            width: dot.box,
            height: dot.box,
            borderWidth: dot.ring,
            top: dot.inset,
            right: dot.inset,
            backgroundColor: "var(--ntpo-bot-wait)",
          }}
          className={cn("absolute rounded-full border-solid bg-clip-padding", place.dotRing)}
        />
      ) : null}
    </span>
  );
}

export function NtpoBotSessionAvatar({
  threadRef,
  size,
  place = "rail",
  surface = "screen",
  waitingCount = 0,
  activity = null,
  chatOpen = false,
  emoji = null,
  accent = null,
  row,
  countInLabel = false,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly size?: keyof typeof CIRCLE | undefined;
  readonly place?: "list" | "rail";
  readonly surface?: NtpoBotAvatarSurface | undefined;
  readonly waitingCount?: number;
  readonly activity?: { readonly state: "reading" | "working" } | null;
  readonly chatOpen?: boolean;
  readonly emoji?: string | null | undefined;
  readonly accent?: NtpoBotAccent | null | undefined;
  readonly row?: NtpoBotRowStatus | undefined;
  readonly countInLabel?: boolean;
}) {
  const face = useNtpoBotSessionFace(threadRef, waitingCount, activity, chatOpen, row);
  return (
    <NtpoBotAvatar
      photoKey={botPictureKey(threadRef.environmentId, threadRef.threadId)}
      size={size}
      state={face.state}
      emoji={emoji}
      accent={accent}
      surface={surface}
      spokenCount={countInLabel ? waitingCount : 0}
      motion={{
        rank: chatOpen ? FACE_MOTION_RANK.header : FACE_MOTION_RANK[place],
        since: face.since,
      }}
    />
  );
}

export interface NtpoBotShownFace {
  readonly state: NtpoBotFaceState;
  readonly since: number | null;
  readonly waitingCount: number;
}

const RESTING_FACE: NtpoBotShownFace = { state: "idle", since: null, waitingCount: 0 };

export function useNtpoBotMainFace(
  activity: { readonly state: "reading" | "working" } | null,
  chatOpen: boolean,
  waitingOverride?: number | null,
): NtpoBotShownFace {
  const botRef = useGlobalAgentStore((state) => state.botRef);
  const readable = useNtpoBotComputerReadable(botRef?.environmentId ?? null) || botRef === null;
  const legacyWaiting = useNtpoBotWaitingCount();
  const waitingCount =
    waitingOverride === undefined ? (legacyWaiting ?? 0) : (waitingOverride ?? 0);
  const threadRef =
    botRef === null || !readable ? null : scopeThreadRef(botRef.environmentId, botRef.threadId);
  const shell = useThreadShell(threadRef);
  const sidebarHolds = useNtpoBotEnabled().enabled && shell?.lastVisitedAt !== undefined;
  const face = useNtpoBotSessionFace(threadRef, waitingCount, activity, chatOpen || sidebarHolds);
  return readable ? { ...face, waitingCount } : RESTING_FACE;
}

export function NtpoBotMainAvatar({
  size,
  activity = null,
  chatOpen = false,
  place = "rail",
  surface = "screen",
  emoji = null,
  countInLabel = false,
  waitingOverride,
}: {
  readonly size?: keyof typeof CIRCLE;
  readonly activity?: { readonly state: "reading" | "working" } | null;
  readonly chatOpen?: boolean;
  readonly place?: "list" | "rail";
  readonly surface?: NtpoBotAvatarSurface | undefined;
  readonly emoji?: string | null | undefined;
  readonly countInLabel?: boolean;
  readonly waitingOverride?: number | null | undefined;
}) {
  const face = useNtpoBotMainFace(activity, chatOpen, waitingOverride);
  const current = useGlobalAgentStore((store) => store.botRef);
  return (
    <NtpoBotAvatar
      photoKey={current ? botPictureKey(current.environmentId, current.threadId) : undefined}
      size={size}
      state={face.state}
      emoji={emoji}
      surface={surface}
      spokenCount={countInLabel ? face.waitingCount : 0}
      motion={{
        rank: chatOpen ? FACE_MOTION_RANK.header : FACE_MOTION_RANK[place],
        since: face.since,
      }}
    />
  );
}
