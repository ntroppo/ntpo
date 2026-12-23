import { useState } from "react";
import { Button } from "~/components/ui/button";
import { ChevronRightIcon } from "~/components/solar";
import type { Evidence } from "../../../../../packages/research-workbench-core/src/model";
import { shortMeasure } from "./tableMeasures";
import { tr } from "./translations";
export function EvidenceList({
  items,
  inspect,
}: {
  items: Evidence[];
  inspect: (e: Evidence) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <span className="my-1 block text-sm font-normal">
      <Button
        variant="ghost-muted"
        size="compact"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronRightIcon
          aria-hidden
          className={`size-4 motion-safe:transition-[rotate] duration-enter ${open ? "rotate-90" : ""}`}
        />
        {tr("근거 {n}개").replace("{n}", String(items.length))}
      </Button>
      {open && (
        <span className="mt-1 block divide-y divide-border rounded-md bg-muted/40 px-2">
          {items.map((e) => (
            <Button
              key={e.id}
              size="compact"
              variant="ghost"
              className="flex w-full justify-start"
              onClick={() => inspect(e)}
            >
              <span className="min-w-0 truncate">{e.file}</span>
              {e.locator.kind === "csv_cell" && (
                <span className="shrink-0 text-meta text-muted-foreground">
                  {tr("{n}행").replace("{n}", String(e.locator.record))}
                </span>
              )}
              <span className="ms-auto max-w-1/2 truncate tabular-nums">
                {e.locator.kind === "csv_cell" ? shortMeasure(e.excerpt) : e.excerpt}
              </span>
            </Button>
          ))}
        </span>
      )}
    </span>
  );
}
