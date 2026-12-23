import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { EllipsisIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { shortMeasure } from "./tableMeasures";
import { role, tr } from "./translations";
import type { Panel } from "./Inspector";
import type {
  Source,
  Evidence,
} from "../../../../../packages/research-workbench-core/src/model.ts";

const roles = ["counter", "reference", "control"] as const;
const links = {
  counter: "반대 근거로 연결",
  reference: "참고로 연결",
  control: "대조군으로 연결",
} as const;

export function EvidenceStep({
  state,
  refs,
  task,
  run,
  onSource,
  source,
  write,
}: Panel & { refs: Evidence[] }) {
  return (
    <div className="min-w-0">
      {!source && !refs.length && (
        <p className="text-reading leading-relaxed text-muted-foreground">
          {tr("표의 셀이나 그림 영역을 선택해 근거로 연결해 주세요.")}
        </p>
      )}
      {refs.length > 0 && (
        <div className="-mx-2 max-h-40 overflow-y-auto">
          {refs.map((e) => (
            <Button
              variant="ghost"
              size="compact"
              key={e.id}
              data-review="source"
              className="w-full justify-start"
              title={e.excerpt.slice(0, 240)}
              onClick={() =>
                void task(async () => {
                  const result = await run<{ text: string; source: Source }>("evidence.resolve", {
                    id: e.id,
                  });
                  onSource(result.source, result.text);
                })
              }
            >
              <span className="shrink-0 text-muted-foreground">{role(e.role)}</span>
              <span className="min-w-0 truncate">{e.file}</span>
              {e.locator.kind === "csv_cell" && (
                <span className="shrink-0 text-muted-foreground">
                  {tr("{n}행").replace("{n}", String(e.locator.record))}
                </span>
              )}
              <span className="min-w-0 flex-1 truncate text-end tabular-nums">
                {e.locator.kind === "csv_cell"
                  ? shortMeasure(e.excerpt).slice(0, 70)
                  : e.excerpt.slice(0, 70)}
              </span>
            </Button>
          ))}
        </div>
      )}
      {source && !state.project.archived && (
        <div className="flex min-w-0 items-center gap-1">
          <Button
            variant="secondary"
            size="compact"
            onClick={() => write("claims.link", { source, role: "support" })}
          >
            {tr("선택한 위치 근거로 추가")}
          </Button>
          <Menu>
            <MenuTrigger
              aria-label={tr("근거 역할")}
              render={<Button variant="ghost-muted" size="icon-xs" />}
            >
              <EllipsisIcon />
            </MenuTrigger>
            <MenuPopup align="end">
              {roles.map((role) => (
                <MenuItem key={role} onClick={() => write("claims.link", { source, role })}>
                  {tr(links[role])}
                </MenuItem>
              ))}
            </MenuPopup>
          </Menu>
        </div>
      )}
    </div>
  );
}
