import { useEffect, useState } from "react";

export function RetryCountdown({ at, count, ko }: { at: number; count: string; ko: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line ntpo/react-effect-budget -- The clock is outside React; it only runs while a wait is on screen.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(1, Math.ceil((at - now) / 1000));
  return ko ? `${seconds}초 뒤에 다시 시도해요${count}` : `Trying again in ${seconds}s${count}`;
}
