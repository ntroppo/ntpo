import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import type { Preview } from "../../../../../packages/research-workbench-core/src/model";
import { tr } from "./translations";
import type { Run } from "./client";
import type { Picked } from "./openReport";
import { watchBytes } from "./useLocalWatch";
type Actions = { run: Run; task: (f: () => Promise<unknown>) => Promise<void> };
export type Staged = {
  picked: Picked | null;
  preview: Preview;
  link?: { linkedProjectId: string; linkedEnvironmentId: string; linkedReportId: string };
};
export type PendingImport =
  | Staged
  | { direct: true; picked: Picked; preview: Preview | null; link?: never };
export async function stageWatch(
  run: Run,
  source: { handle: string } | { fingerprint: string },
  encoding = "utf-8",
): Promise<Staged> {
  const picked = await run<Picked>("watch.stage", source);
  const preview = await run<Preview>("imports.preview", { handle: picked.handle, encoding });
  return { picked, preview };
}
export function Import({
  initial,
  run,
  task,
  commit,
  existing,
}: Actions & {
  initial: PendingImport | null;
  commit: (preview: Preview, name: string) => Promise<void>;
  existing: boolean;
}) {
  const [picked, pick] = useState<Picked | null>(initial?.picked ?? null),
    [preview, show] = useState<Preview | null>(initial?.preview ?? null),
    [name, set] = useState(initial?.preview?.title ?? ""),
    [text, write] = useState("");
  const encoding = "utf-8";
  const [pasting, paste] = useState(false);
  const direct = !!initial && "direct" in initial;
  const check = async (files = picked, body = text, keepName = false) => {
    const p = await run<Preview>("imports.preview", {
      handle: files?.handle,
      text: body,
      encoding,
    });
    if (!keepName) set(p.title);
    show(p);
  };
  const chooseAgain = async () => {
    const files = await run<Picked>("imports.choose");
    pick(files);
    show(null);
    set("");
    paste(false);
    const body = hasBody(files) ? "" : text;
    write(body);
    await check(files, body);
  };
  return (
    <>
      {!direct && (
        <h2 className="text-section font-semibold text-foreground">
          {existing ? tr("새 버전 가져오기") : tr("내 보고서 열기")}
        </h2>
      )}
      {direct && picked ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 pe-8">
            <h2 className="text-section font-semibold text-foreground">{tr("보고서 열기")}</h2>
            <Button variant="ghost-muted" onClick={() => void task(chooseAgain)}>
              {tr("다시 선택")}
            </Button>
          </div>
          {!preview && <p className="text-muted-foreground">{picked.names.join(", ")}</p>}
          {pasting && (
            <>
              <Textarea
                autoFocus
                placeholder={tr("또는 본문을 붙여넣어 주세요")}
                value={text}
                onChange={(event) => write(event.target.value)}
              />
              <Button
                variant="outline"
                onClick={() =>
                  void task(async () => {
                    await check(picked, text, !!name);
                    paste(false);
                  })
                }
              >
                {tr("미리보기")}
              </Button>
            </>
          )}
        </>
      ) : initial?.link ? (
        <p>{tr("대화에서 가져온 현재 파일을 확인해 주세요.")}</p>
      ) : preview?.localWatch ? (
        <>
          <p className="text-muted-foreground">
            {tr("미리보기")} · {preview.localWatch.dir}
          </p>
          <div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                pick(null);
                show(null);
              }}
            >
              {tr("파일 다시 선택")}
            </Button>
          </div>
        </>
      ) : (
        <div className="min-w-0 space-y-3 pt-3">
          <p className="text-sm leading-relaxed text-muted-foreground">
            {tr("Markdown 본문과 CSV, JSON, PNG, JPEG 파일을 한 번에 선택해 주세요.")}
          </p>
          <div data-review="row" className="flex min-w-0 flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                void task(async () => {
                  const result = await run<Picked>("imports.choose");
                  pick(result);
                  show(null);
                  if (text.trim() || hasBody(result)) await check(result);
                })
              }
            >
              {tr("파일 선택")}
            </Button>
            {!pasting && (
              <Button variant="ghost-muted" size="sm" onClick={() => paste(true)}>
                {tr("직접 붙여넣기")}
              </Button>
            )}
          </div>
          {picked && (
            <p className="text-sm leading-relaxed text-muted-foreground">
              {picked.names.join(", ")}
            </p>
          )}
          {pasting && (
            <Textarea
              autoFocus
              placeholder={tr("또는 본문을 붙여넣어 주세요")}
              value={text}
              onChange={(e) => {
                write(e.target.value);
                show(null);
              }}
            />
          )}
          {(picked || pasting) && (
            <Button
              variant="outline"
              size="sm"
              disabled={!picked && !text.trim()}
              onClick={() => void task(() => check())}
            >
              {tr("미리보기")}
            </Button>
          )}
        </div>
      )}
      {preview && (
        <>
          {!existing && (
            <label className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
              {direct ? tr("이름") : tr("프로젝트 이름")}
              <Input
                nativeInput
                size={direct ? "lg" : "sm"}
                maxLength={80}
                value={name}
                onChange={(e) => set(e.target.value)}
              />
            </label>
          )}
          {direct ? (
            <ul className="min-w-0 divide-y divide-border">
              {preview.files.map((file) => (
                <li
                  key={file.name}
                  className="flex min-w-0 items-baseline justify-between gap-3 py-2"
                >
                  <span className="min-w-0 wrap-anywhere">{file.name}</span>
                  <span className="shrink-0 text-muted-foreground">{watchBytes(file.size)}</span>
                </li>
              ))}
            </ul>
          ) : (
            preview.files.map((f) => (
              <div
                key={f.name}
                className="space-y-0.5 rounded-md border border-border bg-muted/20 px-3 py-2 text-sm"
              >
                <div className="font-medium text-foreground">
                  {f.name} · {watchBytes(f.size)}
                </div>
                {f.columns?.length ? (
                  <p className="text-muted-foreground">{f.columns.join(" · ")}</p>
                ) : null}
              </div>
            ))
          )}
        </>
      )}
      {direct && picked && !hasBody(picked) && !pasting && (
        <Button
          variant="ghost-muted"
          className="justify-self-start"
          onClick={() => {
            show(null);
            paste(true);
          }}
        >
          {tr("직접 붙여넣기")}
        </Button>
      )}
      {preview && (
        <>
          {preview.duplicate ? (
            <p className="text-sm leading-relaxed text-muted-foreground">
              {tr("이미 저장된 버전이에요.")}
            </p>
          ) : (
            <Button
              size={direct ? "xl" : "sm"}
              className={direct ? "max-sm:h-10" : undefined}
              disabled={!name.trim()}
              onClick={() => void task(() => commit(preview, name))}
            >
              {tr("가져오기")}
            </Button>
          )}
        </>
      )}
    </>
  );
}

function hasBody(files: Picked) {
  return files.names.some((file) => /\.(md|txt|markdown)$/iu.test(file));
}
