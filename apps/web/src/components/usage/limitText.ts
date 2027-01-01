import { useResearchLocale } from "~/research/i18n";

const NUMBER_UNITS: Readonly<Record<string, string>> = { d: "일", h: "시간", m: "분" };
const duration = (value: string) =>
  value.replace(/(\d+)([dhm])\b/gu, (_, count: string, unit: string) => {
    return `${count}${NUMBER_UNITS[unit] ?? unit}`;
  });

const RULES: ReadonlyArray<readonly [RegExp, (...groups: string[]) => string]> = [
  [/^(\d+) of (\d+) ready$/u, (ready, total) => `${total}개 중 ${ready}개 사용 가능`],
  [/^(\d+) paused or signed out$/u, (count) => `${count}개 일시정지 또는 로그아웃`],
  [/^No active accounts$/u, () => "쓸 수 있는 계정 없음"],
  [/^All active accounts blocked$/u, () => "모든 계정 한도 도달"],
  [/^(\d+) blocked$/u, (count) => `${count}개 한도 도달`],
  [/^(\d+) no reading$/u, (count) => `${count}개 확인 안 됨`],
  [/^next frees in (.+)$/u, (time) => `${duration(time)} 뒤 풀려요`],
  [/^release time unknown$/iu, () => "풀리는 시간 알 수 없음"],
  [/^Frees in (.+)$/u, (time) => `${duration(time)} 뒤 풀려요`],
  [/^resets in (.+)$/iu, (time) => `${duration(time)} 뒤 초기화`],
  [/^resets now$/iu, () => "지금 초기화"],
  [/^Resets momentarily$/iu, () => "곧 초기화"],
  [/^Signed in on (.+)$/u, (devices) => `${devices}에서 로그인`],
  [/^Signed in$/u, () => "로그인됨"],
  [/^(.+) blocked$/u, (models) => `${models} 한도 도달`],
  [/^No current reading$/u, () => "지금 확인된 값 없음"],
  [/^(.+): No accounts reported\.$/u, (source) => `${source}: 알려 준 계정이 없어요.`],
  [/^Weekly$/u, () => "주간"],
  [/^Monthly$/u, () => "월간"],
  [/^Session$/u, () => "5h"],
  [/^This account has no subscription limits\.$/u, () => "이 계정에는 구독 한도가 없어요."],
  [/^Could not read limits\.$/u, () => "한도를 읽지 못했어요."],
  [/^No limits reported\.$/u, () => "알려 준 한도가 없어요."],
  [/^No reset credits banked$/u, () => "모아 둔 초기화 크레딧 없음"],
  [/^(\d+) (?:reset credits? )?banked$/u, (count) => `초기화 크레딧 ${count}개`],
  [/^(\d+) left$/u, (count) => `${count}개 남음`],
  [/^(?:next )?expires in (.+)$/u, (time) => `${duration(time)} 뒤 만료`],
];

/**
 * Limit sentences are composed in shared code that native clients also render, so the web app
 * translates the finished text. Text it does not know, such as a provider's own notice, stays.
 */
export function limitTextKo(text: string): string {
  return text
    .split(" · ")
    .map((part) => {
      for (const [pattern, write] of RULES) {
        const match = pattern.exec(part);
        if (match) return write(...match.slice(1));
      }
      return part;
    })
    .join(" · ");
}

export function useLimitText() {
  const ko = useResearchLocale() === "ko";
  return { ko, text: (value: string) => (ko ? limitTextKo(value) : value) };
}
