import { copyAction, rowMenu } from "~/workspaceContextMenu";
import { studyInfo } from "../study/studyNavigation";
import type { HomeStudy } from "./useHomeStudies";

export function studyMenu(
  row: HomeStudy,
  ko: boolean,
  open: (run?: string, panel?: "evidence" | "decisions") => void,
  extra?: { review?: () => void; archive: () => void; archiveLabel: string },
) {
  const info = studyInfo(row.state);
  const latest = row.state.runs[0];
  return rowMenu(info.title, [
    ...(extra
      ? [
          extra.review && {
            icon: "file-text",
            label: ko ? "검토 열기" : "Open review",
            run: extra.review,
          },
          {
            icon: "layers",
            label: ko ? "실행 보드 열기" : "Open execution board",
            run: () => open(),
          },
          { icon: "archive", label: extra.archiveLabel, run: extra.archive },
        ]
      : [{ icon: "folder", label: ko ? "보고서 열기" : "Open report", run: () => open() }]),
    {
      icon: "layers",
      label: ko ? "근거 보기" : "View evidence",
      run: () => open(undefined, "evidence"),
    },
    {
      icon: "circle-check",
      label: ko ? "판단·승인 보기" : "View decisions",
      run: () => open(undefined, "decisions"),
    },
    latest && {
      icon: "clock",
      label: ko ? "최근 실행 열기" : "Open recent run",
      run: () => open(latest.runId),
    },
    { ...copyAction(ko ? "제목 복사" : "Copy title", info.title), separatorBefore: true },
    !!info.question && copyAction(ko ? "처음 질문 복사" : "Copy original question", info.question),
    !!info.decision && copyAction(ko ? "최근 판단 복사" : "Copy last decision", info.decision.text),
  ]);
}
