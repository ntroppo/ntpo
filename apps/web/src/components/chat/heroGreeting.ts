import { useSyncExternalStore } from "react";

const nextHourIn = () => {
  const now = new Date();
  const next = new Date(now);
  next.setHours(now.getHours() + 1, 0, 1, 0);
  return next.getTime() - now.getTime();
};

const subscribe = (onChange: () => void) => {
  let timer: number;
  const wait = () => {
    timer = window.setTimeout(() => {
      onChange();
      wait();
    }, nextHourIn());
  };
  wait();
  // A sleeping computer pauses the timer, so coming back to the window checks the clock too.
  window.addEventListener("focus", onChange);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener("focus", onChange);
  };
};

/** Follows the clock, on a screen left open as well as when the window regains focus. */
export function useNtpoHeroGreeting(ko: boolean): string {
  return getNtpoHeroGreeting(
    useSyncExternalStore(subscribe, () => new Date().getHours()),
    ko,
  );
}

export function getNtpoHeroGreeting(hour: number, ko: boolean): string {
  const normalized = ((Math.floor(hour) % 24) + 24) % 24;
  if (normalized < 6) {
    return ko ? "어디서부터 이어 갈까요?" : "Where did we leave off?";
  }
  if (normalized < 12) {
    return ko ? "오늘은 무엇부터 할까요?" : "Where should we start today?";
  }
  if (normalized < 18) {
    return ko ? "어떤 작업을 할까요?" : "What should we work on?";
  }
  if (normalized < 22) {
    return ko ? "확인할 결과가 있나요?" : "Any results to check?";
  }
  return ko ? "밤새 맡길 일이 있나요?" : "Anything to run overnight?";
}
