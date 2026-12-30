import { useState } from "react";
import { ClockIcon, TriangleAlertIcon } from "~/components/solar";
import { RetryCountdown } from "~/components/RetryCountdown";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { useEnvironmentIdentities } from "~/state/environments";
import { useResearchLocale } from "../i18n";
import { describeStudyFailures, STUDY_RETRY_LIMIT, type StudyRetry } from "./useHomeStudies";

const STRIP = "flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2 text-sm";

export function StudyRetryText({ retrying }: { readonly retrying: StudyRetry }) {
  const ko = useResearchLocale() === "ko";
  const hosts = new Map(useEnvironmentIdentities().map((h) => [h.environmentId, h.label]));
  const count = ` (${retrying.attempt}/${STUDY_RETRY_LIMIT})`;
  if (retrying.at === null) {
    const names = retrying.failures
      .map((item) => hosts.get(item.environmentId) ?? item.environmentId)
      .join(", ");
    return ko
      ? `${names}의 작업을 다시 불러오고 있어요${count}`
      : `Loading work from ${names} again${count}`;
  }
  return (
    <>
      {describeStudyFailures(retrying.failures, hosts, ko)}.{" "}
      <RetryCountdown key={retrying.at} at={retrying.at} count={count} ko={ko} />
    </>
  );
}

/** Mounted for one run of retries, so closing it lasts until the device answers or they run out. */
export function StudyRetryStrip({
  retrying,
  onRetryNow,
}: {
  readonly retrying: StudyRetry;
  readonly onRetryNow: () => void;
}) {
  const ko = useResearchLocale() === "ko";
  const [closed, setClosed] = useState(false);
  if (closed) return null;
  return (
    <div
      role="group"
      aria-label={ko ? "다시 시도 중" : "Retrying"}
      className={`${STRIP} border-border bg-card text-foreground`}
    >
      {retrying.at === null ? (
        <Spinner size="md" tone="muted" aria-hidden />
      ) : (
        <ClockIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      )}
      <span className="min-w-0 flex-1 tabular-nums">
        <StudyRetryText retrying={retrying} />
      </span>
      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {retrying.at !== null && (
          <Button size="compact" variant="outline" onClick={onRetryNow}>
            {ko ? "지금 시도" : "Try now"}
          </Button>
        )}
        <Button size="compact" variant="ghost-muted" onClick={() => setClosed(true)}>
          {ko ? "닫기" : "Dismiss"}
        </Button>
      </div>
    </div>
  );
}

export function StudyWarningStrip({
  error,
  loading,
  onRetry,
}: {
  readonly error: string;
  readonly loading: boolean;
  readonly onRetry: () => void;
}) {
  const ko = useResearchLocale() === "ko";
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  if (dismissedError === error) return null;
  return (
    <div
      role="alert"
      className={`${STRIP} border-warning/30 bg-warning/10 text-warning-foreground`}
    >
      <TriangleAlertIcon aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 flex-1">{error}</span>
      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        <Button size="compact" variant="outline" disabled={loading} onClick={onRetry}>
          {loading ? (ko ? "확인 중…" : "Checking…") : ko ? "다시 시도" : "Retry"}
        </Button>
        <Button size="compact" variant="ghost-muted" onClick={() => setDismissedError(error)}>
          {ko ? "닫기" : "Dismiss"}
        </Button>
      </div>
    </div>
  );
}
