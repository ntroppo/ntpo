import { useRef, useState, type ReactNode } from "react";
import { EllipsisIcon, XIcon } from "~/components/solar";
import { Button, InlineButton } from "~/components/ui/button";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuTrigger,
} from "~/components/ui/menu";
import { shortMeasure } from "./tableMeasures";
import { tr } from "./translations";

export function CsvSelection({
  file,
  record,
  column,
  name,
  value,
  ask,
  observe,
  review,
  clear,
}: {
  file: string;
  record: number;
  column: number;
  name: string | undefined;
  value: string;
  ask: ((file: string, quote: string, close: () => void) => ReactNode) | undefined;
  observe: ((from: HTMLElement, header?: string) => void) | undefined;
  review: ((action: "read" | "replies", trigger: HTMLElement | null) => void) | undefined;
  clear: () => void;
}) {
  const [exact, showExact] = useState(false);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const short = column === 1 ? value : shortMeasure(value);
  const position = [
    file,
    tr("{n}행").replace("{n}", String(record)),
    name || tr("열") + " " + column,
  ].join(" · ");
  return (
    <>
      <div className="min-w-0 flex-1 text-reading tabular-nums wrap-anywhere">
        <span className="block text-detail text-muted-foreground wrap-anywhere">{position}</span>
        {short === value ? (
          <strong className="font-semibold">{value}</strong>
        ) : (
          <InlineButton
            className="max-w-full"
            tone="picker"
            aria-pressed={exact}
            aria-label={(exact ? tr("소수점 줄이기") : tr("원래 자릿수 보기")) + " · " + value}
            onClick={() => showExact(!exact)}
          >
            <span className="min-w-0 font-semibold whitespace-normal wrap-anywhere">
              {exact ? value : "≈ " + short}
            </span>
          </InlineButton>
        )}
      </div>
      {observe && (
        <Button
          variant="secondary"
          size="sm"
          onClick={(event) => observe(event.currentTarget, name)}
        >
          {tr("주장으로 등록")}
        </Button>
      )}
      {(review || ask) && (
        <Menu open={open} onOpenChange={setOpen}>
          <MenuTrigger
            aria-label={tr("셀 메뉴")}
            render={<Button ref={trigger} variant="ghost" size="icon-sm" />}
          >
            <EllipsisIcon aria-hidden />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuGroup>
              <MenuGroupLabel className="max-w-64 wrap-anywhere">{position}</MenuGroupLabel>
              {review && (
                <>
                  <MenuItem density="touch" onClick={() => review("read", trigger.current)}>
                    {tr("근거 연결")}
                  </MenuItem>
                  <MenuItem density="touch" onClick={() => review("replies", trigger.current)}>
                    {tr("메모 · 질문")}
                  </MenuItem>
                </>
              )}
              {ask?.(file, value, () => setOpen(false))}
            </MenuGroup>
          </MenuPopup>
        </Menu>
      )}
      <Button variant="ghost-muted" size="icon-sm" aria-label={tr("선택 해제")} onClick={clear}>
        <XIcon aria-hidden />
      </Button>
    </>
  );
}
