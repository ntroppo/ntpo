import { useRef, useState, type PointerEvent } from "react";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { tr } from "./translations";
type Rect = { x: number; y: number; w: number; h: number };
const clamp = (v: number) => Math.max(0, Math.min(1, v));
function point(e: PointerEvent<HTMLDivElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
}
export function ImageRegion({
  url,
  name,
  initial,
  onSelect,
}: {
  url: string;
  name: string;
  initial: Rect;
  onSelect: (r: Rect) => void;
}) {
  const [region, set] = useState<Rect>(initial);
  const drag = useRef<{ id: number; origin: ReturnType<typeof point>; previous: Rect } | null>(
    null,
  );
  const [draft, edit] = useState<{ key: string; text: string } | null>(null);
  const valid =
    region.w > 0 &&
    region.h > 0 &&
    region.x + region.w <= 1 &&
    region.y + region.h <= 1 &&
    draft?.text !== "";
  function move(e: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || current.id !== e.pointerId) return;
    const start = current.origin,
      end = point(e);
    if (start.x === end.x || start.y === end.y) {
      set(current.previous);
      return;
    }
    set({
      x: Math.min(start.x, end.x),
      y: Math.min(start.y, end.y),
      w: Math.abs(start.x - end.x),
      h: Math.abs(start.y - end.y),
    });
  }
  function cancel(e: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== e.pointerId) return;
    set(drag.current.previous);
    drag.current = null;
  }
  return (
    <div data-review="article" className="min-w-0 space-y-4">
      <div
        data-review="image"
        className="relative inline-block max-w-full cursor-crosshair touch-none overflow-hidden rounded-lg select-none"
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary || drag.current) return;
          if (e.nativeEvent.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
          edit(null);
          drag.current = { id: e.pointerId, origin: point(e), previous: region };
        }}
        onPointerMove={move}
        onPointerUp={(e) => {
          if (drag.current?.id === e.pointerId) {
            move(e);
            drag.current = null;
          }
        }}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
      >
        <img className="block max-w-full" draggable={false} src={url} alt={name} />
        <i
          aria-hidden
          className="pointer-events-none absolute rounded-sm border-2 border-info bg-info/15"
          style={{
            left: region.x * 100 + "%",
            top: region.y * 100 + "%",
            width: region.w * 100 + "%",
            height: region.h * 100 + "%",
          }}
        />
      </div>
      <div className="grid grid-cols-4 gap-2">
        {(["x", "y", "w", "h"] as const).map((key) => (
          <label key={key} className="min-w-0 text-sm text-muted-foreground">
            {key}
            <Input
              nativeInput
              size="sm"
              type="number"
              min={0}
              max={1}
              step="any"
              value={draft?.key === key ? draft.text : Number(region[key].toFixed(5))}
              onBlur={() => edit(null)}
              onChange={(e) => {
                const text = e.target.value;
                edit({ key, text });
                if (text !== "" && Number.isFinite(Number(text))) {
                  const value = clamp(Number(text));
                  const next = { ...region, [key]: value };
                  if (key === "x") next.w = Math.min(next.w, 1 - value);
                  if (key === "y") next.h = Math.min(next.h, 1 - value);
                  set(next);
                }
              }}
            />
          </label>
        ))}
      </div>
      {!valid && (
        <p role="status" className="text-sm text-warning">
          {tr("이미지 안에서 너비와 높이를 지정해 주세요.")}
        </p>
      )}
      <Button variant="outline" size="sm" disabled={!valid} onClick={() => onSelect(region)}>
        {tr("영역 선택")}
      </Button>
    </div>
  );
}
