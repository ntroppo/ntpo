import { Button } from "~/components/ui/button";
import type { WatchCandidate } from "../../../../../packages/research-workbench-core/src/model";
import { watchTitle } from "./useLocalWatch";
import { tr } from "./translations";

export function WatchNotice({
  candidate,
  preview,
  dismiss,
  title,
}: {
  candidate: WatchCandidate | undefined;
  preview: (fingerprint: string) => void;
  dismiss: (fingerprint: string) => void;
  title?: string;
}) {
  if (candidate?.status !== "ready") return null;
  return (
    <div
      role="status"
      className="flex min-w-0 shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-1 text-sm"
    >
      <span className="min-w-0 flex-1 truncate">
        {title
          ? title + " · " + watchTitle(candidate)
          : tr("새 결과 파일 $1개가 준비됐어요").replace("$1", String(candidate.files.length))}
      </span>
      <Button variant="outline" size="sm" onClick={() => preview(candidate.fingerprint)}>
        {tr("미리보기")}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => dismiss(candidate.fingerprint)}>
        {tr("무시")}
      </Button>
    </div>
  );
}
