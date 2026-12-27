import type { ScopedThreadRef } from "@ntpo/contracts";
import { use, useEffect, useState, type ReactNode } from "react";

import { useAssetUrlRefresh, useAssetUrlState } from "~/assets/assetUrls";
import { DownloadIcon, PanelRightIcon, XIcon } from "~/components/solar";
import { formatBytes } from "~/lib/formatBytes";
import { cn } from "~/lib/utils";
import { useResearchLocale } from "~/research/i18n";
import { useRightPanelStore } from "~/rightPanelStore";
import { useFilesystemReadAccess } from "~/state/filesystem";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { WorkspaceMutationIdContext } from "./ChatMarkdownMedia";
import { CsvExplorerChart } from "./CsvExplorerChart";
import { detectCsvExplorerColumns } from "./csvExplorerModel";
import type { ExpandedImagePreview } from "./ExpandedImagePreview";
import { ResultImage, ResultLog, ResultSvg, ResultTable } from "./RemoteResultFileBodies";
import { loadRemoteTextPreview, type RemoteTextPreviewResult } from "./remoteResultFileFetch";
import { parseDelimitedResultPreview, type RemoteResultFileEntry } from "./remoteResultFilesModel";
import { useRemoteResultDownload } from "./useRemoteResultDownload";

interface RemoteResultFilePreviewProps {
  readonly file: RemoteResultFileEntry;
  readonly threadRef: ScopedThreadRef;
  readonly onClose: () => void;
  readonly onImageExpand?: ((preview: ExpandedImagePreview) => void) | undefined;
}

export function RemoteResultFilePreview(props: RemoteResultFilePreviewProps) {
  const [retry, setRetry] = useState<{ attempt: number; url: string | null }>({
    attempt: 0,
    url: null,
  });
  return (
    <PreviewPanel
      key={retry.attempt}
      {...props}
      retriedUrl={retry.url}
      onRetry={(url) => setRetry({ attempt: retry.attempt + 1, url })}
    />
  );
}

/** Null while loading. A later URL for the same file replaces the text once it has loaded. */
function useRemoteText(url: string | null, tail: boolean, ko: boolean) {
  const [result, setResult] = useState<RemoteTextPreviewResult | null>(null);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Reads the open preview's file and aborts the read when it closes or its URL changes.
  useEffect(() => {
    if (url === null) return;
    const controller = new AbortController();
    void loadRemoteTextPreview(url, controller.signal, ko, { tail }).then((next) => {
      if (!controller.signal.aborted) setResult(next);
    });
    return () => controller.abort();
  }, [url, tail, ko]);
  return result;
}

function PreviewPanel({
  file,
  threadRef,
  onClose,
  onImageExpand,
  retriedUrl,
  onRetry,
}: RemoteResultFilePreviewProps & {
  readonly retriedUrl: string | null;
  readonly onRetry: (url: string | null) => void;
}) {
  const ko = useResearchLocale() === "ko";
  const [showChart, setShowChart] = useState(false);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const access = useFilesystemReadAccess(threadRef.environmentId);
  const resource = {
    _tag: "workspace-file" as const,
    threadId: threadRef.threadId,
    path: file.path,
  };
  const asset = useAssetUrlState(
    threadRef.environmentId,
    resource,
    use(WorkspaceMutationIdContext),
  );
  const refreshUrl = useAssetUrlRefresh(threadRef.environmentId, resource);
  const { saving, save } = useRemoteResultDownload(file, threadRef, ko);
  const src = retriedUrl ?? (asset._tag === "Success" ? asset.url : null);
  const readable = access.canReadFiles;
  const loaded = useRemoteText(
    readable && file.kind !== "image" ? src : null,
    file.kind === "log",
    ko,
  );
  const table =
    file.kind === "table" && loaded?.kind === "text"
      ? parseDelimitedResultPreview(loaded.text, file.extension === ".tsv" ? "\t" : ",")
      : null;
  const canChart = table !== null && detectCsvExplorerColumns(table).yCandidates.length > 0;

  const retry = () => {
    setRetrying(true);
    void refreshUrl()
      .catch(() => null)
      .then(onRetry);
  };
  const missing = (
    <PreviewNotice onRetry={retry} retrying={retrying} ko={ko}>
      {ko
        ? "파일을 찾을 수 없어요. 이동되거나 삭제되었을 수 있어요."
        : "This file was not found. It may have been moved or deleted."}
    </PreviewNotice>
  );

  const body = () => {
    if (!readable) {
      if (access.isPending) return <PreviewLoading ko={ko} />;
      if (access.error !== null)
        return (
          <PreviewNotice>
            {ko
              ? "서버에 연결되어 있지 않아요. 연결되면 미리보기를 보여드릴게요."
              : "This server is not connected. The preview appears once it is."}
          </PreviewNotice>
        );
      return (
        <PreviewNotice>
          {ko
            ? "이 연결에는 파일을 읽을 권한이 없어요. 권한이 있는 링크로 다시 연결해 주세요."
            : "This connection cannot read files. Pair again with a link that allows it."}
        </PreviewNotice>
      );
    }
    if (src === null) return asset._tag === "Failure" ? missing : <PreviewLoading ko={ko} />;
    if (failedSrc === src) return missing;
    if (file.kind === "image") {
      const expand = onImageExpand
        ? () =>
            onImageExpand({
              images: [
                {
                  src,
                  name: file.name,
                  actionsSource: {
                    kind: "image",
                    name: file.name,
                    src,
                    asset: { environmentId: threadRef.environmentId, resource },
                  },
                },
              ],
              index: 0,
            })
        : undefined;
      return (
        <ResultImage
          src={src}
          name={file.name}
          ko={ko}
          onError={() => setFailedSrc(src)}
          onExpand={expand}
        />
      );
    }
    if (loaded === null) return <PreviewLoading ko={ko} />;
    switch (loaded.kind) {
      case "missing":
        return missing;
      case "error":
        return (
          <PreviewNotice onRetry={retry} retrying={retrying} ko={ko}>
            {loaded.message}
          </PreviewNotice>
        );
      case "too-large":
        return (
          <PreviewNotice>
            {ko
              ? `파일이 커서(${formatBytes(loaded.sizeBytes)}) 미리 볼 수 없어요. 내 PC에 저장해서 확인해 주세요.`
              : `This file is too large to preview (${formatBytes(loaded.sizeBytes)}). Save it to view it.`}
          </PreviewNotice>
        );
      case "binary":
        return (
          <PreviewNotice>
            {ko
              ? "텍스트로 읽을 수 없는 파일이에요. 내 PC에 저장해서 확인해 주세요."
              : "This file is not readable as text. Save it to view it."}
          </PreviewNotice>
        );
      case "text":
        break;
    }
    if (loaded.text.trim() === "")
      return (
        <PreviewNotice>
          {loaded.truncated
            ? ko
              ? "한 줄이 너무 길어 미리 볼 수 없어요. 내 PC에 저장해서 확인해 주세요."
              : "The lines are too long to preview. Save the file to view it."
            : ko
              ? "아직 내용이 없는 파일이에요."
              : "This file is empty."}
        </PreviewNotice>
      );
    if (file.kind === "svg")
      return (
        <ResultSvg
          file={file}
          text={loaded.text}
          src={src}
          threadRef={threadRef}
          ko={ko}
          onError={() => setFailedSrc(src)}
        />
      );
    if (table === null)
      return <ResultLog name={file.name} text={loaded.text} partial={loaded.truncated} ko={ko} />;
    return showChart && canChart ? (
      <CsvExplorerChart
        name={file.name}
        table={table}
        partial={loaded.truncated}
        threadRef={threadRef}
        ko={ko}
      />
    ) : (
      <ResultTable
        name={file.name}
        text={loaded.text}
        table={table}
        partial={loaded.truncated}
        ko={ko}
      />
    );
  };

  return (
    <section
      aria-label={ko ? `${file.name} 미리보기` : `${file.name} preview`}
      className="mt-1.5 overflow-hidden rounded-md border border-border bg-card text-start"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border/60 px-3 py-1.5">
        <div className="flex min-w-32 flex-1 items-baseline gap-2">
          <span className="max-w-full shrink-0 truncate text-sm font-medium text-foreground">
            {file.name}
          </span>
          {file.path !== file.name ? (
            <span className="min-w-0 truncate text-meta text-muted-foreground">{file.path}</span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {canChart ? (
            <TableViewToggle showChart={showChart} onChange={setShowChart} ko={ko} />
          ) : null}
          <Button
            type="button"
            variant="ghost-muted"
            size="xs"
            onClick={() => useRightPanelStore.getState().openFile(threadRef, file.path)}
          >
            <PanelRightIcon aria-hidden className="size-3" />
            <span>{ko ? "우측 패널에서 열기" : "Open in panel"}</span>
          </Button>
          <Button
            type="button"
            variant="ghost-muted"
            size="xs"
            onClick={save}
            disabled={saving || !readable}
            aria-busy={saving}
          >
            {saving ? <Spinner size="xs" /> : <DownloadIcon aria-hidden className="size-3" />}
            <span>{ko ? "내 PC에 저장" : "Save"}</span>
          </Button>
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-xs"
            onClick={onClose}
            aria-label={ko ? "미리보기 닫기" : "Close preview"}
          >
            <XIcon aria-hidden className="size-3" />
          </Button>
        </div>
      </div>
      {body()}
    </section>
  );
}

function TableViewToggle({
  showChart,
  onChange,
  ko,
}: {
  readonly showChart: boolean;
  readonly onChange: (showChart: boolean) => void;
  readonly ko: boolean;
}) {
  const options = [
    { id: "table", label: ko ? "표" : "Table", chart: false },
    { id: "chart", label: ko ? "차트" : "Chart", chart: true },
  ] as const;
  return (
    <div
      role="group"
      aria-label={ko ? "보기 방식" : "View"}
      className="inline-flex items-center rounded-md border border-border p-0.5 text-xs"
    >
      {options.map(({ id, label, chart }) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(chart)}
          aria-pressed={showChart === chart}
          className={cn(
            "cursor-pointer rounded-sm px-2 py-0.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            showChart === chart
              ? "bg-secondary font-medium text-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function PreviewLoading({ ko }: { readonly ko: boolean }) {
  return (
    <p role="status" className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground">
      <Spinner size="xs" />
      {ko ? "불러오는 중이에요" : "Loading"}
    </p>
  );
}

function PreviewNotice({
  children,
  onRetry,
  retrying = false,
  ko = false,
}: {
  readonly children: ReactNode;
  readonly onRetry?: (() => void) | undefined;
  readonly retrying?: boolean;
  readonly ko?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 py-3 text-sm text-muted-foreground">
      <p role="status">{children}</p>
      {onRetry ? (
        <Button type="button" variant="ghost" size="xs" onClick={onRetry} disabled={retrying}>
          {ko ? "다시 시도" : "Try again"}
        </Button>
      ) : null}
    </div>
  );
}
