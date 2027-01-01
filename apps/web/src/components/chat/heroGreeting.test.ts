import { expect, it } from "vite-plus/test";

import { getNtpoHeroGreeting } from "./heroGreeting";

it("returns localized calm greetings for each time-of-day bucket", () => {
  expect(getNtpoHeroGreeting(2, true)).toBe("어디서부터 이어 갈까요?");
  expect(getNtpoHeroGreeting(2, false)).toBe("Where did we leave off?");
  expect(getNtpoHeroGreeting(8, true)).toBe("오늘은 무엇부터 할까요?");
  expect(getNtpoHeroGreeting(8, false)).toBe("Where should we start today?");
  expect(getNtpoHeroGreeting(14, true)).toBe("어떤 작업을 할까요?");
  expect(getNtpoHeroGreeting(14, false)).toBe("What should we work on?");
  expect(getNtpoHeroGreeting(19, true)).toBe("확인할 결과가 있나요?");
  expect(getNtpoHeroGreeting(19, false)).toBe("Any results to check?");
  expect(getNtpoHeroGreeting(23, true)).toBe("밤새 맡길 일이 있나요?");
  expect(getNtpoHeroGreeting(23, false)).toBe("Anything to run overnight?");
});
