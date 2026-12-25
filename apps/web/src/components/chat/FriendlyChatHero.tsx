import { MessageSquareIcon, ServerIcon, TerminalIcon } from "~/components/solar";
import { cn } from "~/lib/utils";
import { ProviderLogo } from "./ProviderLogo";

export type FriendlyAgentDriver = "claudeAgent" | "codex" | null;

export interface FriendlyChatHeroProps {
  readonly driver: FriendlyAgentDriver;
  readonly ko: boolean;
  readonly serverLabel?: string | null | undefined;
  readonly serverConnected?: boolean | undefined;
  readonly onPickStarter?: ((prompt: string) => void) | undefined;
  readonly onOpenTerminal?: (() => void) | undefined;
  readonly children?: React.ReactNode;
}

const STARTERS_KO: ReadonlyArray<string> = [
  "프로젝트 구조와 최근 변경 사항 요약해 줘",
  "최근 실행 로그를 표와 차트로 정리해 줘",
  "이 서버 환경 상태와 실행 중인 작업 확인해 줘",
];

const STARTERS_EN: ReadonlyArray<string> = [
  "Summarize the project structure and recent changes",
  "Analyze the latest run logs with a table and chart",
  "Check this server's environment and running tasks",
];

export function resolveFriendlyAgentCopy(driver: FriendlyAgentDriver, ko: boolean) {
  if (driver === "claudeAgent") {
    return {
      name: "Claude",
      heading: ko ? "Claude와 대화를 시작해 보세요" : "Start chatting with Claude",
      subtitle: ko
        ? "Claude에게 코드 검사, 실험 결과 시각화 또는 변경을 요청해 보세요."
        : "Ask Claude to inspect code, visualize results, or make changes.",
    };
  }
  if (driver === "codex") {
    return {
      name: "Codex",
      heading: ko ? "Codex와 대화를 시작해 보세요" : "Start chatting with Codex",
      subtitle: ko
        ? "Codex에게 코드 검사, 실험 결과 시각화 또는 변경을 요청해 보세요."
        : "Ask Codex to inspect code, visualize results, or make changes.",
    };
  }
  return {
    name: ko ? "에이전트" : "Agent",
    heading: ko ? "무엇이든 물어보세요" : "What should we work on?",
    subtitle: ko
      ? "코드 검사, 실험 결과 시각화, 변경 요청까지 대화로 바로 진행해요."
      : "Inspect code, visualize experiment results, or request changes right here.",
  };
}

export function FriendlyChatHero({
  driver,
  ko,
  serverLabel,
  serverConnected = true,
  onPickStarter,
  onOpenTerminal,
  children,
}: FriendlyChatHeroProps) {
  const copy = resolveFriendlyAgentCopy(driver, ko);
  const starters = ko ? STARTERS_KO : STARTERS_EN;

  return (
    <div
      data-friendly-chat-hero
      className="mx-auto mb-2 flex w-full max-w-(--chat-content-max-width) flex-col items-center gap-3 text-center"
    >
      <div className="rounded-2xl border border-border/60 bg-card/70 p-3 shadow-2xs">
        {driver ? (
          <ProviderLogo driver={driver} className="size-6" />
        ) : (
          <MessageSquareIcon aria-hidden className="size-6 text-foreground/85" />
        )}
      </div>

      <div className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight text-foreground @md/chat-lane:text-2xl">
          {copy.heading}
        </h1>
        <p className="max-w-md text-sm text-muted-foreground break-keep">{copy.subtitle}</p>
      </div>

      {onPickStarter ? (
        <div
          role="group"
          aria-label={ko ? "추천 시작 질문" : "Suggested starters"}
          className="flex flex-wrap items-center justify-center gap-1.5"
        >
          {starters.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => onPickStarter(prompt)}
              className="pointer-events-auto cursor-pointer rounded-full border border-border/70 bg-card/50 px-3 py-1 text-xs text-muted-foreground transition-colors outline-none hover:border-border hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              {prompt}
            </button>
          ))}
        </div>
      ) : null}

      {(serverLabel || children || onOpenTerminal) && (
        <div className="flex w-full min-w-0 flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
          {serverLabel ? (
            <span className="inline-flex items-center gap-1.5 text-xs">
              <span
                aria-hidden
                className={cn(
                  "size-1.5 rounded-full",
                  serverConnected ? "bg-success" : "border border-muted-foreground",
                )}
              />
              <ServerIcon aria-hidden className="size-3.5 shrink-0" />
              <span className="max-w-44 truncate font-medium text-foreground/85">
                {serverLabel}
              </span>
            </span>
          ) : null}
          {children}
          {onOpenTerminal ? (
            <button
              type="button"
              onClick={onOpenTerminal}
              className="pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors outline-none hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <TerminalIcon aria-hidden className="size-3.5 shrink-0" />
              <span>{ko ? "터미널" : "Terminal"}</span>
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
