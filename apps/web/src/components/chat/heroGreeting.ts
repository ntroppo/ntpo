import { useSyncExternalStore } from "react";

const subscribe = (onChange: () => void) => {
  window.addEventListener("focus", onChange);
  return () => window.removeEventListener("focus", onChange);
};

/** Follows the clock when the window regains focus, so an app left open overnight says good morning. */
export function useNtpoHeroGreeting(ko: boolean): string {
  return getNtpoHeroGreeting(
    useSyncExternalStore(subscribe, () => new Date().getHours()),
    ko,
  );
}

/** Calm time-of-day greeting for the home and new chat screens. */
export function getNtpoHeroGreeting(hour: number, ko: boolean): string {
  const normalized = ((Math.floor(hour) % 24) + 24) % 24;
  if (normalized < 6) {
    return ko ? "이른 시간이네요. 무리하지 마세요." : "Early hours. Take it easy.";
  }
  if (normalized < 12) {
    return ko
      ? "좋은 아침이에요. 무엇부터 시작할까요?"
      : "Good morning. What should we start with?";
  }
  if (normalized < 18) {
    return ko ? "무엇을 해볼까요?" : "What can we work on?";
  }
  if (normalized < 22) {
    return ko ? "오늘 마무리할 작업이 있나요?" : "Wrapping anything up today?";
  }
  return ko ? "늦은 밤이네요. 천천히 진행해요." : "Late night. Let's take it steady.";
}
