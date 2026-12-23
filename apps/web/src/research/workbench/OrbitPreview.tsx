import type { ReactNode } from "react";
import { Button } from "~/components/ui/button";
import { useResearchLocale } from "../i18n";
import type { UnifiedOrbit as Orbit } from "../home/mergeOrbits";
import type { Observation } from "../../../../../packages/research-workbench-core/src/execution.ts";
import { tr } from "./translations";

export interface DeckItem {
  readonly key: string;
  readonly kind: "chat" | "orbit";
  readonly title: string;
  readonly attention: boolean;
  readonly error: boolean;
  readonly meta: ReactNode;
  readonly reason: string;
  readonly orbit?: Orbit | undefined;
  readonly observation?: "recent" | "history" | undefined;
  readonly observations: readonly Observation[];
  readonly action: { readonly label: string; readonly run: () => void };
  readonly secondary?: { readonly label: string; readonly run: () => void } | undefined;
  readonly links: readonly {
    readonly key: string;
    readonly title: string;
    readonly open: () => void;
  }[];
}

export function DeckMeta({ item }: { item: DeckItem }) {
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-meta text-muted-foreground tabular-nums">
      <span className="flex min-w-0 items-center gap-1 truncate">{item.meta}</span>
    </div>
  );
}

/** The selected study or chat, with everything needed to act on it without opening it first. */
export function OrbitPreview({ item }: { item: DeckItem }) {
  const chat = item.kind === "chat";
  return (
    <div
      data-review="orbit-preview"
      aria-label={item.title}
      className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-6 py-5 break-keep"
    >
      <div className="space-y-2">
        <DeckMeta item={item} />
        <h2 className="text-section font-semibold tracking-tight text-foreground">
          {item.orbit?.primary ? "★ " : ""}
          {item.title}
        </h2>
      </div>
      {item.attention || item.orbit?.intervention ? (
        <div data-review="orbit-reason" className="text-sm text-foreground">
          <p className="text-reading font-semibold text-muted-foreground">
            {chat ? tr("답변을 기다리는 대화") : tr("개입 이유")}
          </p>
          <p className="mt-0.5 leading-relaxed">{item.reason}</p>
        </div>
      ) : (
        <p className="text-sm leading-relaxed text-muted-foreground">{item.reason}</p>
      )}
      {item.links.length > 0 && (
        <section className="space-y-1.5" aria-label={tr("함께 확인할 항목")}>
          <h3 className="text-section font-semibold text-muted-foreground">
            {tr("함께 확인할 항목")}
          </h3>
          <ul data-review="orbit-tags" className="divide-y divide-border border-y border-border">
            {item.links.map((link) => (
              <li key={link.key}>
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full justify-between"
                  onClick={link.open}
                >
                  <span className="truncate">{link.title}</span>
                  <span aria-hidden>→</span>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {item.observations.length > 0 && (
        <section className="space-y-1.5" aria-label={tr("최근 관측")}>
          <h3 className="text-section font-semibold text-muted-foreground">{tr("최근 관측")}</h3>
          <div className="space-y-1 rounded-md bg-code px-3 py-2">
            {item.observations.map((o) => (
              <ObservationLine key={o.alias + "/" + o.name} item={o} />
            ))}
          </div>
        </section>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <Button
          data-review={chat ? "chat-action" : "orbit-action"}
          onClick={item.action.run}
          aria-label={item.title + " · " + item.action.label}
        >
          {item.action.label}
          <span aria-hidden>→</span>
        </Button>
        {item.secondary && (
          <Button variant="outline" onClick={item.secondary.run}>
            {item.secondary.label}
          </Button>
        )}
      </div>
    </div>
  );
}

function ObservationLine({ item: o }: { item: Observation }) {
  const locale = useResearchLocale();
  const at = (time: number) =>
    new Date(time).toLocaleString(locale, {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  return (
    <p
      data-review="observation-line"
      className="font-mono text-meta text-muted-foreground tabular-nums"
    >
      tmux · {o.alias} / {o.name} ·{" "}
      {o.state === "ended"
        ? tr("종료")
        : o.state === "idle"
          ? tr("셸 대기 추정")
          : tr("프로세스 감지")}{" "}
      · {at(o.checked)}
      {o.gpu.length > 0 && (
        <span className="block">
          {tr("GPU 기록 ·")} {o.gpu.join("% / ")}% · {o.gpuDate ?? tr("측정 시각 미상")}
        </span>
      )}
    </p>
  );
}
