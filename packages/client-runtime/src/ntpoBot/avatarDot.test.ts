import { describe, expect, it } from "vite-plus/test";

import { ntpoBotWaitingDot } from "./avatarDot.ts";
import {
  closest,
  crestTopRightPoints,
  inAvatar,
  WEB_AVATAR_SIZES,
} from "./faceGeometry.testkit.ts";

const BORDER = 1;

describe("ntpoBotWaitingDot: the waiting dot clears the treble-crest mark at every avatar size", () => {
  const crestTopRight = crestTopRightPoints();

  it.each(WEB_AVATAR_SIZES)(
    "leaves a gap between the dot and the treble-crest mark at $circle px",
    ({ circle, head }) => {
      const dot = ntpoBotWaitingDot(circle);
      const centre = {
        x: circle - BORDER - dot.inset - dot.box / 2,
        y: BORDER + dot.inset + dot.box / 2,
      };
      const placed = crestTopRight.map((point) => inAvatar(point, circle, head));
      const gap = closest([centre], placed) - dot.size / 2;
      expect(gap).toBeGreaterThan(0.4);
    },
  );

  it("keeps the dot near 0.28 of the circle, between 6 and 10 px", () => {
    expect(WEB_AVATAR_SIZES.map(({ circle }) => ntpoBotWaitingDot(circle).size)).toEqual([
      6, 8, 10, 10,
    ]);
  });
});
