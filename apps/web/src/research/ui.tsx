import type { ReactNode } from "react";

import {
  BotIcon,
  ChevronDownIcon,
  EyeIcon,
  LockIcon,
  ShieldAlertIcon,
  TriangleAlertIcon,
  UserRoundIcon,
} from "~/components/solar";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";

import type { ResearchFailure } from "./client";
import { type ResearchLocale, type ResearchMessages, useResearchText } from "./i18n";

export function failureText(text: ResearchMessages, failure: ResearchFailure): string {
  switch (failure.kind) {
    case "research":
      return text.reason[failure.reason];
    case "authorization":
      return text.noPermission;
    case "unavailable":
    case "interrupted":
      return text.unavailable;
  }
}

export function ResearchFailureNotice(props: {
  readonly failure: ResearchFailure | null;
  readonly onRetry?: () => void;
  readonly className?: string;
}) {
  const text = useResearchText();
  const failure = props.failure;
  if (failure === null || failure.kind === "interrupted") return null;
  const detail =
    failure.kind === "research" || failure.kind === "unavailable" ? failure.message : "";
  const Icon = failure.kind === "authorization" ? ShieldAlertIcon : TriangleAlertIcon;
  return (
    <div
      role="alert"
      data-failure={failure.kind === "research" ? failure.reason : failure.kind}
      className={cn(
        "flex items-start gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-foreground",
        props.className,
      )}
    >
      <Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <p>{failureText(text, failure)}</p>
        {detail ? (
          <p className="mt-0.5 break-words text-muted-foreground">
            {text.serverSaid}: {detail}
          </p>
        ) : null}
      </div>
      {props.onRetry ? (
        <Button size="xs" variant="outline" onClick={props.onRetry}>
          {text.retry}
        </Button>
      ) : null}
    </div>
  );
}

export type RecordKind = "observed" | "proposal" | "user_card" | "decision";

const KIND_STYLE: Readonly<Record<RecordKind, string>> = {
  observed: "border-info/30 bg-info/10 text-info-foreground",
  proposal: "border-dashed border-foreground/40 text-foreground",
  user_card: "border-border text-foreground",
  decision: "border-foreground bg-foreground text-background",
};

export function RecordKindLabel(props: { readonly kind: RecordKind }) {
  const text = useResearchText();
  const label = {
    observed: text.kindObserved,
    proposal: text.kindProposal,
    user_card: text.kindUserCard,
    decision: text.kindDecision,
  }[props.kind];
  const Icon = {
    observed: EyeIcon,
    proposal: BotIcon,
    user_card: UserRoundIcon,
    decision: LockIcon,
  }[props.kind];
  return (
    <span
      data-record-kind={props.kind}
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-sm border px-1.5 text-2xs font-medium",
        KIND_STYLE[props.kind],
      )}
    >
      <Icon className="size-3" aria-hidden />
      {label}
    </span>
  );
}

export function ResearchSection(props: {
  readonly title: ReactNode;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
  readonly labelledBy?: string;
}) {
  return (
    <section
      aria-labelledby={props.labelledBy}
      className={cn("flex min-w-0 flex-col gap-2", props.className)}
    >
      <div className="flex min-h-7 items-center gap-2">
        <h3
          id={props.labelledBy}
          className="min-w-0 flex-1 truncate text-meta font-semibold text-foreground"
        >
          {props.title}
        </h3>
        {props.actions}
      </div>
      {props.children}
    </section>
  );
}

export function formatResearchTime(iso: string, locale: ResearchLocale): string {
  return formatReportDate(iso, locale, true) ?? iso;
}

/** One date style everywhere: "12월 17일 (오후 5:00)", with the year only outside this year. */
export function formatReportDate(
  value: string | number,
  locale: ResearchLocale,
  withTime = false,
): string | null {
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.getTime() <= 0) return null;
  const thisYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleString(locale === "ko" ? "ko-KR" : "en-US", {
    ...(thisYear ? {} : { year: "numeric" }),
    month: locale === "ko" ? "long" : "short",
    day: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  });
}

export function shortSha(sha: string): string {
  return sha.slice(0, 12);
}

// One disclosure look for research: title left, chevron at the row end that flips when open.
export function DisclosureSummary(props: { readonly children: ReactNode }) {
  return (
    <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded-md text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
      <span className="min-w-0">{props.children}</span>
      <ChevronDownIcon
        aria-hidden
        className="size-4 shrink-0 text-muted-foreground transition-transform duration-enter ease-legato motion-reduce:transition-none [details[open]>summary>&]:rotate-180"
      />
    </summary>
  );
}
