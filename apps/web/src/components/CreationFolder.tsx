import {
  ensureBrowseDirectoryPath,
  getBrowseParentPath,
  resolveProjectPathForDispatch,
} from "@ntpo/client-runtime/state/projects";
import { getNewProjectPathPreview } from "@ntpo/client-runtime/operations/projects";
import { isHostPath, normalizeProjectPathForComparison } from "@ntpo/shared/path";
import type { EnvironmentId } from "@ntpo/contracts";
import { useState, type KeyboardEvent } from "react";
import { useResearchLocale } from "~/research/i18n";
import { filesystemEnvironment, useFilesystemReadAccess } from "~/state/filesystem";
import { useEnvironmentQuery } from "~/state/query";
import {
  ArrowLeftIcon,
  SearchIcon,
  XIcon,
  ServerIcon,
  ArrowUpIcon,
  FolderIcon,
  ChevronRightIcon,
  HomeIcon,
} from "~/components/solar";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogPanel,
  DialogFooter,
} from "./ui/dialog";

type Props = {
  environmentId: EnvironmentId;
  machine: string;
  initialPath?: string | undefined;
  projectName?: string;
  disabled?: boolean;
  onPick: (folder: string) => void;
};

export function CreationFolder(props: Props) {
  const ko = useResearchLocale() === "ko";
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        size="compact"
        variant="outline"
        disabled={props.disabled}
        onClick={() => setOpen(true)}
      >
        <FolderIcon aria-hidden />
        {ko ? "폴더 선택" : "Browse"}
      </Button>
      {open && <FolderDialog key={props.environmentId} {...props} close={() => setOpen(false)} />}
    </>
  );
}

function pressedEnter(event: KeyboardEvent<HTMLInputElement>) {
  return (
    event.key === "Enter" && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229
  );
}

function FolderDialog({
  environmentId,
  machine,
  initialPath,
  projectName,
  close,
  onPick,
  disabled,
}: Props & { close: () => void }) {
  const ko = useResearchLocale() === "ko";
  const [path, setPath] = useState(initialPath || "~/");
  const [input, setInput] = useState(path);
  const [history, setHistory] = useState<string[]>([]);
  const [filter, setFilter] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const access = useFilesystemReadAccess(environmentId);
  const query = useEnvironmentQuery(
    access.canReadFiles
      ? filesystemEnvironment.browse({
          environmentId,
          input: { partialPath: ensureBrowseDirectoryPath(path) },
        })
      : null,
  );
  const error = access.canReadFiles
    ? query.error
    : access.isPending
      ? null
      : (access.error ?? (ko ? "폴더를 읽을 권한이 없어요." : "Folder access is unavailable."));
  const data = access.canReadFiles && !query.isPending && !error ? query.data : null;
  const parentPath = getBrowseParentPath(data?.parentPath ?? path);
  const current = data?.parentPath;
  const previous = history.at(-1);
  const edited = input.trim() !== path;
  const needle = filter.trim().toLowerCase();
  const entries = data?.entries.filter(
    ({ name }) => (showHidden || !name.startsWith(".")) && name.toLowerCase().includes(needle),
  );
  const openPath = (next: string, back = false) => {
    if (back) setHistory(history.slice(0, -1));
    else if (current && current !== next) setHistory([...history, current]);
    if (next === path) query.refresh();
    setPath(next);
    setInput(next);
    setFilter("");
  };
  const go = () => {
    const value = input.trim();
    if (!value) return;
    const base = current ?? previous;
    if (value === "~" || isHostPath(value)) openPath(value);
    else if (base) openPath(resolveProjectPathForDispatch("./" + value, base));
  };
  const canGo =
    !!input.trim() && !!(current || previous || input.trim() === "~" || isHostPath(input.trim()));
  const canConfirm = !!data && !edited && !needle && !disabled;
  const preview = current && projectName ? getNewProjectPathPreview(current, projectName) : current;
  const proposedPath = projectName && preview ? normalizeProjectPathForComparison(preview) : null;
  const nameTaken =
    proposedPath !== null &&
    data?.entries.some(
      (entry) => normalizeProjectPathForComparison(entry.fullPath) === proposedPath,
    );
  return (
    <Dialog
      open
      onOpenChange={(value) => {
        if (!value) close();
      }}
    >
      <DialogPopup className="sm:max-w-xl" onKeyDown={(event) => event.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>
            {projectName !== undefined
              ? ko
                ? "상위 폴더 선택"
                : "Choose parent folder"
              : ko
                ? "작업 폴더 선택"
                : "Choose working folder"}
          </DialogTitle>
          <DialogDescription>
            <span className="flex items-center gap-2 wrap-anywhere">
              <ServerIcon className="size-4 shrink-0" aria-hidden />
              {machine}
            </span>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="grid gap-3">
            <div className="flex items-center gap-1">
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={ko ? "뒤로" : "Back"}
                disabled={!previous}
                onClick={() => previous && openPath(previous, true)}
              >
                <ArrowLeftIcon />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={ko ? "홈 폴더" : "Home folder"}
                onClick={() => openPath("~/")}
              >
                <HomeIcon />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={ko ? "상위로" : "Up one level"}
                disabled={!parentPath}
                onClick={() => parentPath && openPath(parentPath)}
              >
                <ArrowUpIcon />
              </Button>
              <Input
                size="sm"
                className="min-w-0 flex-1"
                value={input}
                maxLength={511}
                spellCheck={false}
                autoComplete="off"
                dir="ltr"
                aria-label={ko ? "폴더 경로" : "Folder path"}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (pressedEnter(e)) {
                    e.preventDefault();
                    go();
                  }
                }}
              />
              <Button size="compact" variant="outline" disabled={!canGo} onClick={go}>
                {ko ? "이동" : "Go"}
              </Button>
            </div>
            <div className="overflow-hidden rounded-lg border border-border">
              <div className="flex items-center gap-2 border-b border-border bg-muted/25 px-3 py-1 text-sm focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring/50">
                <SearchIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <Input
                  type="search"
                  unstyled
                  className="min-w-0 flex-1"
                  size="sm"
                  value={filter}
                  disabled={!data}
                  placeholder={ko ? "이 폴더에서 검색" : "Filter folders"}
                  aria-label={ko ? "폴더 검색" : "Filter folders"}
                  onChange={(event) => setFilter(event.target.value)}
                  onKeyDown={(event) => {
                    if (pressedEnter(event) && needle && entries?.length === 1 && entries[0]) {
                      event.preventDefault();
                      openPath(entries[0].fullPath);
                    }
                  }}
                />
                {filter && (
                  <Button
                    size="icon-sm"
                    variant="ghost-muted"
                    aria-label={ko ? "검색 지우기" : "Clear filter"}
                    onClick={() => setFilter("")}
                  >
                    <XIcon />
                  </Button>
                )}
                {entries && (
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {ko
                      ? `${entries.length}개`
                      : entries.length === 1
                        ? "1 folder"
                        : `${entries.length} folders`}
                  </span>
                )}
              </div>
              <div
                key={JSON.stringify([path, needle])}
                className="h-[clamp(7rem,29vh,16rem)] overflow-y-auto p-1"
              >
                {error ? (
                  <p role="alert" className="p-3 text-sm text-destructive-foreground wrap-anywhere">
                    {error}
                  </p>
                ) : !entries ? (
                  <p role="status" className="p-3 text-sm text-muted-foreground">
                    {ko ? "폴더를 불러오는 중…" : "Loading folders…"}
                  </p>
                ) : !entries.length ? (
                  <p className="p-3 text-sm text-muted-foreground">
                    {needle
                      ? ko
                        ? "검색과 일치하는 폴더가 없어요."
                        : "No matching folders."
                      : ko
                        ? "표시할 하위 폴더가 없어요."
                        : "No visible subfolders."}
                  </p>
                ) : (
                  entries.map((entry) => (
                    <Button
                      key={entry.fullPath}
                      size="sm"
                      variant="ghost-muted"
                      className="flex w-full justify-start"
                      onClick={() => openPath(entry.fullPath)}
                    >
                      <FolderIcon aria-hidden />
                      <span className="min-w-0 flex-1 truncate text-start text-foreground">
                        {entry.name}
                      </span>
                      <ChevronRightIcon aria-hidden className="ms-auto" />
                    </Button>
                  ))
                )}
              </div>
            </div>
            <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-muted-foreground">
              <Checkbox checked={showHidden} onCheckedChange={setShowHidden} />
              {ko ? "숨김 폴더 표시" : "Show hidden folders"}
            </label>
            <div className="min-h-11 text-sm wrap-anywhere" aria-live="polite">
              {edited
                ? ko
                  ? "이동을 눌러 입력한 경로를 확인해 주세요."
                  : "Go to the typed path before selecting it."
                : needle
                  ? ko
                    ? "폴더를 열거나 검색을 지워 주세요."
                    : "Open a folder or clear the filter."
                  : preview && (
                      <>
                        <span className="block text-xs text-muted-foreground">
                          {projectName
                            ? ko
                              ? "프로젝트 생성 예정 경로"
                              : "Planned project path"
                            : projectName !== undefined
                              ? ko
                                ? "선택한 상위 폴더"
                                : "Selected parent folder"
                              : ko
                                ? "선택한 작업 폴더"
                                : "Selected working folder"}
                        </span>
                        <bdi className="mt-1 block max-h-20 overflow-auto select-text" dir="ltr">
                          {preview}
                        </bdi>
                        {nameTaken && (
                          <p className="mt-1 text-sm text-muted-foreground">
                            {ko
                              ? "같은 이름의 폴더가 있어요. 새 폴더 이름 끝에 번호가 붙어요."
                              : "A folder with this name already exists. The new folder will have a number at the end."}
                          </p>
                        )}
                      </>
                    )}
            </div>
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={close}>
            {ko ? "취소" : "Cancel"}
          </Button>
          <Button
            size="sm"
            disabled={!canConfirm}
            onClick={() => {
              if (canConfirm && data) {
                onPick(data.parentPath);
                close();
              }
            }}
          >
            {ko ? "이 폴더 선택" : "Use this folder"}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
