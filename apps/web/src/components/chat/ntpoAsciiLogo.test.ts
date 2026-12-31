import { describe, expect, it } from "vite-plus/test";

import {
  getNtpoHeroGreeting,
  NTPO_ASCII_LOGO_COLS,
  NTPO_ASCII_LOGO_ROWS,
  renderNtpoAsciiLogoFrame,
} from "./ntpoAsciiLogo";

describe("ntpoAsciiLogo", () => {
  it("renders a full fixed-dimension ASCII logo frame", () => {
    const lines = renderNtpoAsciiLogoFrame();
    expect(lines).toHaveLength(NTPO_ASCII_LOGO_ROWS);
    for (const line of lines) {
      expect(line).toHaveLength(NTPO_ASCII_LOGO_COLS);
    }
    const nonSpace = lines.join("").replaceAll(" ", "");
    expect(nonSpace.length).toBeGreaterThan(200);
  });

  it("shifts shading when the directional light changes", () => {
    const leftTop = renderNtpoAsciiLogoFrame(-0.8, -0.6).join("\n");
    const rightBottom = renderNtpoAsciiLogoFrame(0.8, 0.6).join("\n");
    expect(rightBottom).not.toBe(leftTop);
  });

  it("returns localized calm greetings for each time-of-day bucket", () => {
    expect(getNtpoHeroGreeting(2, true)).toBe("이른 시간이네요. 무리하지 마세요.");
    expect(getNtpoHeroGreeting(2, false)).toBe("Early hours. Take it easy.");
    expect(getNtpoHeroGreeting(8, true)).toBe("좋은 아침이에요. 무엇부터 시작할까요?");
    expect(getNtpoHeroGreeting(8, false)).toBe("Good morning. What should we start with?");
    expect(getNtpoHeroGreeting(14, true)).toBe("무엇을 해볼까요?");
    expect(getNtpoHeroGreeting(14, false)).toBe("What can we work on?");
    expect(getNtpoHeroGreeting(19, true)).toBe("오늘 마무리할 작업이 있나요?");
    expect(getNtpoHeroGreeting(19, false)).toBe("Wrapping anything up today?");
    expect(getNtpoHeroGreeting(23, true)).toBe("늦은 밤이네요. 천천히 진행해요.");
    expect(getNtpoHeroGreeting(23, false)).toBe("Late night. Let's take it steady.");
  });
});
