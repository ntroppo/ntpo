import type { ScopedThreadRef } from "@ntpo/contracts";
import { useId, useState } from "react";

import { DownloadIcon, FileTextIcon, ImageIcon, TableIcon } from "~/components/solar";
import { cn } from "~/lib/utils";
import { useResearchLocale } from "~/research/i18n";
import { Spinner } from "../ui/spinner";
import { CollapsibleRegion, DisclosureChevron } from "../ui/collapsible";
import type { ExpandedImagePreview } from "./ExpandedImagePreview";
import { RemoteResultFilePreview } from "./RemoteResultFilePreview";
import { extractRemoteResultFiles, type RemoteResultFileEntry } from "./remoteResultFilesModel";
import { useRemoteResultDownload } from "./useRemoteResultDownload";

const KIND_ICONS = {
  image: ImageIcon,
  svg: ImageIcon,
  table: TableIcon,
  log: FileTextIcon,
} as const;

interface ResultFileSources {
  readonly messageText: string;
  readonly turnFiles?: ReadonlyArray<{ readonly path: string }> | undefined;
  readonly cwd?: string | undefined;
  readonly onImageExpand?: ((preview: ExpandedImagePreview) => void) | undefined;
}

export function RemoteResultFilesTray({
  threadRef,
  isStreaming,
  ...sources
}: ResultFileSources & {
  readonly threadRef: ScopedThreadRef | null | undefined;
  readonly isStreaming: boolean;
}) {
  // Mounted only once settled, so a streaming message is not rescanned on every delta.
  return isStreaming || !threadRef ? null : <SettledTray threadRef={threadRef} {...sources} />;
}

function SettledTray({
  messageText,
  turnFiles,
  cwd,
  threadRef,
  onImageExpand,
}: ResultFileSources & { readonly threadRef: ScopedThreadRef }) {
  const ko = useResearchLocale() === "ko";
  const previewId = useId();
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const files = extractRemoteResultFiles({ messageText, turnFiles, cwd });
  if (files.length === 0) return null;
  const selectedFile = files.find((file) => file.path === selectedPath);

  return (
    <div className="mt-2">
      <div
        role="group"
        aria-label={ko ? "결과 파일" : "Result files"}
        className="flex flex-wrap items-center gap-1.5"
      >
        {files.map((file) => (
          <ResultFileChip
            key={file.path}
            file={file}
            // Runs often write the same file name into sibling folders.
            label={
              files.some((other) => other !== file && other.name === file.name)
                ? file.path
                : file.name
            }
            threadRef={threadRef}
            previewId={previewId}
            open={file === selectedFile}
            onToggle={() => setSelectedPath(file === selectedFile ? null : file.path)}
            ko={ko}
          />
        ))}
      </div>
      <CollapsibleRegion open={selectedFile !== undefined}>
        {selectedFile ? (
          <div id={previewId}>
            <RemoteResultFilePreview
              key={selectedFile.path}
              file={selectedFile}
              threadRef={threadRef}
              onClose={() => setSelectedPath(null)}
              onImageExpand={onImageExpand}
            />
          </div>
        ) : null}
      </CollapsibleRegion>
    </div>
  );
}

function ResultFileChip({
  file,
  label,
  threadRef,
  previewId,
  open,
  onToggle,
  ko,
}: {
  readonly file: RemoteResultFileEntry;
  readonly label: string;
  readonly threadRef: ScopedThreadRef;
  readonly previewId: string;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly ko: boolean;
}) {
  const { saving, save } = useRemoteResultDownload(file, threadRef, ko);
  const KindIcon = KIND_ICONS[file.kind];
  return (
    <div
      className={cn(
        "inline-flex h-7 max-w-full items-center rounded-md border text-xs transition-colors pointer-coarse:h-11",
        open ? "border-primary bg-primary/10" : "border-border",
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={open ? previewId : undefined}
        className="inline-flex h-full min-w-0 cursor-pointer items-center gap-1.5 rounded-l-md pr-1 pl-2 text-foreground outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <KindIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="max-w-72 truncate">{label}</span>
        <DisclosureChevron open={open} placement="trailing" tone="muted" className="size-3" />
      </button>
      <button
        type="button"
        onClick={save}
        disabled={saving}
        aria-busy={saving}
        aria-label={ko ? `${label} 내 PC에 저장` : `Save ${label}`}
        className="inline-flex h-full w-7 shrink-0 cursor-pointer items-center justify-center rounded-r-md text-muted-foreground outline-none hover:bg-muted/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default pointer-coarse:w-11"
      >
        {saving ? <Spinner size="xs" /> : <DownloadIcon aria-hidden className="size-3" />}
      </button>
    </div>
  );
}
