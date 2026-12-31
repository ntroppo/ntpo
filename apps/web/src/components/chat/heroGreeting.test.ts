import { expect, it } from "vite-plus/test";

import { getNtpoHeroGreeting } from "./heroGreeting";

it("returns localized calm greetings for each time-of-day bucket", () => {
  expect(getNtpoHeroGreeting(2, true)).toBe("고요한 새벽이에요. 한 박자 쉬어 가도 돼요.");
  expect(getNtpoHeroGreeting(2, false)).toBe("Quiet hours. Skip a beat if you like.");
  expect(getNtpoHeroGreeting(8, true)).toBe("새 아침이에요. 첫 박자를 맞춰 볼까요?");
  expect(getNtpoHeroGreeting(8, false)).toBe("A new morning. Ready for the first beat?");
  expect(getNtpoHeroGreeting(14, true)).toBe("빠르게, 하지만 너무 빠르지 않게.");
  expect(getNtpoHeroGreeting(14, false)).toBe("Fast, but not too fast.");
  expect(getNtpoHeroGreeting(19, true)).toBe("오늘의 마지막 박자예요. 무엇을 마무리할까요?");
  expect(getNtpoHeroGreeting(19, false)).toBe("Today's last beat. What should we wrap up?");
  expect(getNtpoHeroGreeting(23, true)).toBe("밤에는 한 박자 느리게 가요.");
  expect(getNtpoHeroGreeting(23, false)).toBe("At night, we play it slower.");
});
