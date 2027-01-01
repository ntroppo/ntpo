import { expect, it } from "vite-plus/test";

import { limitTextKo } from "./limitText";

it("translates each part of a composed limit sentence", () => {
  expect(limitTextKo("1 of 3 ready · 1 paused or signed out")).toBe(
    "3개 중 1개 사용 가능 · 1개 일시정지 또는 로그아웃",
  );
  expect(limitTextKo("All active accounts blocked · next frees in 2d 3h")).toBe(
    "모든 계정 한도 도달 · 2일 3시간 뒤 풀려요",
  );
  expect(limitTextKo("resets in 5h 12m")).toBe("5시간 12분 뒤 초기화");
  expect(limitTextKo("2 reset credits banked · next expires in 40m")).toBe(
    "초기화 크레딧 2개 · 40분 뒤 만료",
  );
});

it("translates the notices shown in place of a limit", () => {
  expect(limitTextKo("This account has no subscription limits.")).toBe(
    "이 계정에는 구독 한도가 없어요.",
  );
  expect(limitTextKo("Could not read limits.")).toBe("한도를 읽지 못했어요.");
  expect(limitTextKo("No limits reported.")).toBe("알려 준 한도가 없어요.");
});

it("keeps text it does not know", () => {
  expect(limitTextKo("Provider says: come back later")).toBe("Provider says: come back later");
});
