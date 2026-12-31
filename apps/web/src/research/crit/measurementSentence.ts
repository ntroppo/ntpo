import type { StudyView } from "@ntpo/contracts";
import { resultChange, resultMetricLabel } from "../board/BoardResult";
import { trustedPair } from "../study/StudyExecutiveStrip";

/** States the measured change in one sentence, or null when the report already quotes it. */
export function measurementSentence(view: StudyView, ko: boolean) {
  const pair = trustedPair(view);
  if (!pair) return null;
  const { metric, from, to, unit } = pair;
  const value = (n: number) => n + (unit === "%" ? "" : " ") + unit;
  // Stock study reports already quote both values in a single baseline → condition sentence.
  const original = view.material.interpretation;
  if (
    (original.includes(from + " →") || original.includes(value(from))) &&
    (original.includes(value(to)) || original.includes(to + " " + unit))
  )
    return null;
  const name = resultMetricLabel(metric, ko);
  const delta = unit === "%" || (from > 0 && to >= 0) ? resultChange(pair, ko) : null;
  const amount = delta?.amount ? delta.label.replace(/^[+-]/u, "") : "";
  if (!ko) {
    if (to === from) return `${name} stayed at ${value(from)}.`;
    return `${name} ${to < from ? "fell" : "rose"}${amount ? " by " + amount + "," : ""} from ${value(from)} to ${value(to)}.`;
  }
  const final = (text: string) => (text.charCodeAt(text.length - 1) - 0xac00) % 28;
  const subject = name + (/[가-힣]$/u.test(name) ? (final(name) ? "은" : "는") : " 값은");
  const ending = /[가-힣]$/u.test(unit) ? final(unit) : 0;
  if (from === to)
    return `${subject} 두 조건 모두 ${value(from)}${ending ? "이었어요" : "였어요"}.`;
  const suffix = ending && ending !== 8 ? "으로" : "로";
  return `${subject} ${value(from)}에서 ${value(to)}${suffix} ${amount && amount + " "}${to < from ? "줄었어요" : "늘었어요"}.`;
}
