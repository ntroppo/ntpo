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

/** The name comes from "allegro ma non troppo", so every greeting speaks in tempo. */
export function getNtpoHeroGreeting(hour: number, ko: boolean): string {
  const normalized = ((Math.floor(hour) % 24) + 24) % 24;
  if (normalized < 6) {
    return ko
      ? "고요한 새벽이에요. 한 박자 쉬어 가도 돼요."
      : "Quiet hours. Skip a beat if you like.";
  }
  if (normalized < 12) {
    return ko
      ? "새 아침이에요. 첫 박자를 맞춰 볼까요?"
      : "A new morning. Ready for the first beat?";
  }
  if (normalized < 18) {
    return ko ? "빠르게, 하지만 너무 빠르지 않게." : "Fast, but not too fast.";
  }
  if (normalized < 22) {
    return ko
      ? "오늘의 마지막 박자예요. 무엇을 마무리할까요?"
      : "Today's last beat. What should we wrap up?";
  }
  return ko ? "밤에는 한 박자 느리게 가요." : "At night, we play it slower.";
}
