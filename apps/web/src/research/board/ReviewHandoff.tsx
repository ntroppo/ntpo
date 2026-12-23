import type { ResearchReportDocument } from "@ntpo/contracts";
import { useContext, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Button } from "~/components/ui/button";
import { FileTextIcon } from "~/components/solar";
import { useResearch, ResearchHost } from "../context";
import { useResearchLocale } from "../i18n";
import { message } from "../workbench/client";
import { BoardResult } from "./BoardResult";
import { transferReport } from "./reviewTransfer";

export function ReviewHandoff({
  document: doc,
  summary = false,
}: {
  document: ResearchReportDocument;
  summary?: boolean;
}) {
  const board = useContext(BoardResult);
  const host = useContext(ResearchHost);
  const { calls, permissions } = useResearch();
  const navigate = useNavigate();
  const [busy, lock] = useState(false);
  const [error, warn] = useState("");
  const ko = useResearchLocale() === "ko";
  const environmentId = board?.environmentId ?? host;
  if (!window.reviewBridge || !environmentId || !permissions.reportRead) return null;
  const { projectId, reportId, sha256, version } = doc.version;
  const start = async () => {
    if (busy) return;
    lock(true);
    warn("");
    try {
      const latest = await calls.reportRead({ reportId });
      if (
        !latest.ok ||
        latest.value.version.projectId !== projectId ||
        latest.value.version.version !== version ||
        latest.value.version.sha256 !== sha256
      )
        throw Error("SOURCE_CHANGED");
      let current = latest.value;
      let studyId = board?.state.study?.studyId;
      if (current.studyAvailable) {
        const result = await calls.reportRead({
          reportId,
          version,
          study: { schema: 1, projectId, shellDigest: sha256 },
        });
        if (
          !result.ok ||
          !result.value.study ||
          result.value.version.sha256 !== sha256 ||
          result.value.version.projectId !== projectId
        )
          throw Error("SOURCE_CHANGED");
        current = result.value;
        if (!studyId && permissions.studyStateGet) {
          const state = await calls.studyStateGet({ projectId });
          if (state.ok) {
            if (state.value.latestReportId === reportId) studyId = state.value.study?.studyId;
            else
              for (const id of state.value.relatedStudyIds ?? []) {
                const other = await calls.studyStateGet({ projectId, studyId: id });
                if (
                  other.ok &&
                  other.value.study?.studyId === id &&
                  other.value.latestReportId === reportId
                ) {
                  studyId = id;
                  break;
                }
              }
          }
        }
      }
      const { id, version: target } = await transferReport(current, environmentId, studyId);
      await navigate({
        to: "/review/$projectId",
        params: { projectId: id },
        search: { intent: "handoff", target },
      });
    } catch (e) {
      warn(
        (e instanceof Error && message(e.message)) ||
          (ko
            ? "검토로 넘기지 못했어요. 최신 보고서와 연결 상태를 확인해 주세요."
            : "Could not open the review. Check the latest report and connection."),
      );
    } finally {
      lock(false);
    }
  };
  return (
    <div className="space-y-1">
      <Button
        type="button"
        variant="outline"
        size={summary ? "default" : "sm-multiline"}
        disabled={busy}
        onClick={() => void start()}
      >
        {!summary && <FileTextIcon />}
        {busy
          ? ko
            ? "보고서 확인 중"
            : "Checking report"
          : summary
            ? ko
              ? "정밀 검토"
              : "Detailed review"
            : ko
              ? "정밀 검토(조건 비교 · 주장 판단)로 열기"
              : "Open detailed review · Compare conditions and assess claims"}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
