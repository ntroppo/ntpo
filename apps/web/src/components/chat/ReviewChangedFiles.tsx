import type { ScopedThreadRef } from "@ntpo/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { resolveAssetUrl } from "~/assets/assetUrls";
import { useEnvironmentHttpBaseUrl } from "~/state/environments";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { assetEnvironment } from "~/state/assets";
import { prepareChatPreview, reportGroups } from "~/research/workbench/chatTransfer";
import { message } from "~/research/workbench/client";
import { tr } from "~/research/workbench/translations";
import { readBinaryPreview } from "../files/readBinaryPreview";
import { Button } from "../ui/button";

export function ReviewChangedFiles({
  files,
  thread,
  projectId,
}: {
  files: readonly { path: string; kind: string }[];
  thread: ScopedThreadRef;
  projectId: string;
}) {
  const groups = reportGroups(files);
  const navigate = useNavigate();
  const base = useEnvironmentHttpBaseUrl(thread.environmentId);
  const create = useAtomQueryRunner(assetEnvironment.createUrl, {
    refresh: true,
    reportFailure: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, warn] = useState("");
  async function preview(paths: string[]) {
    if (!base || busy) return;
    setBusy(true);
    warn("");
    try {
      const target = await prepareChatPreview(
        paths,
        projectId,
        thread.environmentId,
        thread.threadId,
        async (path) => {
          const result = await create({
            environmentId: thread.environmentId,
            input: {
              resource: {
                _tag: "workspace-file",
                disposition: "attachment",
                threadId: thread.threadId,
                path,
              },
            },
          });
          const url = result._tag === "Success" && resolveAssetUrl(base, result.value.relativeUrl);
          if (!url) throw Error("UNAVAILABLE");
          return readBinaryPreview(url, AbortSignal.timeout(30000));
        },
      );
      await navigate({ to: "/review", search: { intent: "chat", target } });
    } catch (e) {
      warn(
        e instanceof Error && e.message === "TOTAL_LIMIT"
          ? tr("대화에서 가져올 수 있는 파일은 합계 50 MiB까지예요.")
          : message(e instanceof Error ? e.message : "") ||
              tr("현재 파일을 읽지 못했어요. 연결과 파일 위치를 확인해 주세요."),
      );
    } finally {
      setBusy(false);
    }
  }
  if (!groups.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {groups.map((paths) => (
        <Button
          key={paths[0]}
          variant="ghost"
          size="sm"
          disabled={busy || !base}
          title={paths.join("\n")}
          onClick={() => void preview(paths)}
        >
          {tr("보고서로 열기")} · {paths[0]}
          {paths.length > 1 ? " +" + (paths.length - 1) : ""}
        </Button>
      ))}
      {error && <p role="status">{error}</p>}
    </div>
  );
}
