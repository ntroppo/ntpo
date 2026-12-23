import { describe, expect, it } from "vite-plus/test";

import type { NtpoBotFaceState } from "./face.ts";
import { ntpoBotAvatarSignal } from "./avatar.ts";
import {
  NTPO_BOT_BADGE,
  NTPO_BOT_CREST_PATH,
  NTPO_BOT_CREST_STROKE_WIDTH,
  NTPO_BOT_CREST_TIP_CIRCLE,
  NTPO_BOT_HEAD_RECT,
  NTPO_BOT_MARK_VIEW_BOX,
  NTPO_BOT_WAITING_COLOR,
  ntpoBotMarkArt,
} from "./faceHead.ts";
import { flattenPath } from "./faceGeometry.testkit.ts";

const STATES: ReadonlyArray<NtpoBotFaceState> = [
  "idle",
  "reading",
  "working",
  "waiting",
  "failed",
  "finished",
  "sleeping",
];

describe("ntpoBotMarkArt: confirmed Treble-Crest Bot geometry", () => {
  it("uses the 32x32 Treble-Crest head and treble-clef crest geometry", () => {
    expect(NTPO_BOT_MARK_VIEW_BOX).toBe("0 0 32 32");
    expect(NTPO_BOT_CREST_STROKE_WIDTH).toBe(2.0);
    expect(NTPO_BOT_CREST_TIP_CIRCLE).toEqual({ cx: 16.4, cy: 2.6, r: 1.25 });
    expect(NTPO_BOT_HEAD_RECT).toEqual({
      x: 6.4,
      y: 12.6,
      width: 19.2,
      height: 14.8,
      rx: 7.3,
    });
    expect(NTPO_BOT_BADGE.cutoutRadius).toBe(6.3);
    expect(NTPO_BOT_WAITING_COLOR).toEqual({ dark: "#f59e0b", light: "#d97706" });

    const points = flattenPath(NTPO_BOT_CREST_PATH).flat();
    expect(points.length).toBeGreaterThanOrEqual(32);
    for (const point of points) {
      expect(point.x).toBeGreaterThanOrEqual(12);
      expect(point.x).toBeLessThanOrEqual(21);
      expect(point.y).toBeGreaterThanOrEqual(1.5);
      expect(point.y).toBeLessThanOrEqual(14);
    }
  });

  it("maps idle to calm pill eyes and sleeping to closed dimmed arcs without motion", () => {
    const idle = ntpoBotMarkArt("idle");
    expect(idle.variant).toBe("idle");
    expect(idle.eyes).toBe("idle");
    expect(idle.badge).toBe("none");
    expect(idle.dimmed).toBe(false);
    expect(idle.swaying).toBe(false);
    expect(idle.animated).toBe(false);

    const sleeping = ntpoBotMarkArt("sleeping");
    expect(sleeping.variant).toBe("idle");
    expect(sleeping.eyes).toBe("sleeping");
    expect(sleeping.badge).toBe("none");
    expect(sleeping.dimmed).toBe(true);
    expect(sleeping.swaying).toBe(false);
    expect(sleeping.animated).toBe(false);
  });

  it("maps working and reading to treble-crest swaying at 1.25s and 2.3s tempos", () => {
    const working = ntpoBotMarkArt("working");
    expect(working.variant).toBe("working");
    expect(working.eyes).toBe("idle");
    expect(working.badge).toBe("none");
    expect(working.swaying).toBe(true);
    expect(working.swayDurationMs).toBe(1250);
    expect(working.animated).toBe(true);

    const reading = ntpoBotMarkArt("reading");
    expect(reading.variant).toBe("working");
    expect(reading.eyes).toBe("idle");
    expect(reading.badge).toBe("none");
    expect(reading.swaying).toBe(true);
    expect(reading.swayDurationMs).toBe(2300);
    expect(reading.animated).toBe(true);
  });

  it("maps finished to static smiling eyes and check badge", () => {
    const art = ntpoBotMarkArt("finished");
    expect(art.variant).toBe("done");
    expect(art.eyes).toBe("done");
    expect(art.badge).toBe("done");
    expect(art.tone).toBe("success");
    expect(art.swaying).toBe(false);
    expect(art.animated).toBe(false);
  });

  it("maps waiting and failed to static glancing/cross eyes and corner badges with zero motion", () => {
    const waiting = ntpoBotMarkArt("waiting");
    expect(waiting.variant).toBe("waiting");
    expect(waiting.eyes).toBe("waiting");
    expect(waiting.badge).toBe("waiting");
    expect(waiting.tone).toBe("warning");
    expect(waiting.swaying).toBe(false);
    expect(waiting.animated).toBe(false);

    const failed = ntpoBotMarkArt("failed");
    expect(failed.variant).toBe("failed");
    expect(failed.eyes).toBe("failed");
    expect(failed.badge).toBe("failed");
    expect(failed.tone).toBe("destructive");
    expect(failed.swaying).toBe(false);
    expect(failed.animated).toBe(false);
  });

  it("covers every NtpoBotFaceState cleanly alongside avatar signals", () => {
    for (const state of STATES) {
      const art = ntpoBotMarkArt(state);
      const signal = ntpoBotAvatarSignal(state, false);
      expect(art.viewBox).toBe("0 0 32 32");
      expect(art.eyeShapes.length).toBe(2);
      expect(signal.waitingDot).toBe(state === "waiting");
    }
  });
});
