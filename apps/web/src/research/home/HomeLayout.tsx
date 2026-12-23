import { useState } from "react";
import { Button } from "~/components/ui/button";
import { MenuCheckboxItem } from "~/components/ui/menu";
import { useResearchLocale } from "../i18n";

const storageKey = "ntpo:study-layout:v1";
export const sections = ["action", "live", "other", "new", "past"] as const;
type Section = (typeof sections)[number];
type Layout = {
  order: readonly Section[];
  compact: boolean;
  hidePast: boolean;
  showChats: boolean;
};
const defaultLayout: Layout = { order: sections, compact: false, hidePast: false, showChats: true };

export function readLayout(): Layout {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (
      data &&
      typeof data === "object" &&
      "order" in data &&
      Array.isArray(data.order) &&
      data.order.length === sections.length &&
      sections.every((k) => Array.isArray(data.order) && data.order.includes(k)) &&
      "compact" in data &&
      typeof data.compact === "boolean" &&
      "hidePast" in data &&
      typeof data.hidePast === "boolean"
    ) {
      return {
        order: data.order,
        compact: data.compact,
        hidePast: data.hidePast,
        showChats: !("showChats" in data && data.showChats === false),
      };
    }
  } catch {
    return defaultLayout;
  }
  return defaultLayout;
}

function saveLayout(layout: Layout) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(layout));
    return true;
  } catch {
    return false;
  }
}

export function ChatVisibilityItem({
  layout,
  onSave,
}: {
  layout: Layout;
  onSave: (layout: Layout) => void;
}) {
  const ko = useResearchLocale() === "ko";
  const [failed, fail] = useState(false);
  return (
    <>
      <MenuCheckboxItem
        variant="switch"
        checked={layout.showChats}
        closeOnClick={false}
        onCheckedChange={(showChats) => {
          const next = { ...layout, showChats };
          const saved = saveLayout(next);
          fail(!saved);
          if (saved) onSave(next);
        }}
      >
        <span className="text-sm break-keep">
          {ko ? "진행·응답 대기 대화 표시" : "Show active chats and chats awaiting a reply"}
        </span>
      </MenuCheckboxItem>
      {failed && (
        <p role="alert" className="px-2 py-1 text-detail break-keep text-destructive">
          {ko
            ? "설정을 저장하지 못했어요. 기기 저장 공간을 확인한 뒤 다시 시도해 주세요."
            : "Could not save this setting. Check device storage and try again."}
        </p>
      )}
    </>
  );
}

export function HomeLayout({
  layout,
  onSave,
  labels,
}: {
  layout: Layout;
  onSave: (l: Layout) => void;
  labels: Record<Section, string>;
}) {
  const ko = useResearchLocale() === "ko";
  const [draft, edit] = useState(layout);
  const [failed, fail] = useState(false);
  const move = (index: number, by: number) => {
    const order = [...draft.order];
    const current = order[index];
    if (!current) return;
    order.splice(index, 1);
    order.splice(index + by, 0, current);
    edit({ ...draft, order });
  };
  return (
    <div className="space-y-3 rounded-md border p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="mr-auto">{ko ? "홈 구성" : "Home layout"}</strong>
        <Button size="compact" variant="ghost-muted" onClick={() => edit(defaultLayout)}>
          {ko ? "기본값" : "Reset"}
        </Button>
        <Button
          size="compact"
          variant="outline"
          onClick={() =>
            edit({
              ...defaultLayout,
              showChats: draft.showChats,
              order: ["new", "action", "live", "other", "past"],
            })
          }
        >
          {ko ? "질문 먼저" : "Question first"}
        </Button>
        <Button
          size="compact"
          variant="outline"
          onClick={() =>
            edit({
              order: ["live", "action", "other", "past", "new"],
              compact: true,
              hidePast: false,
              showChats: draft.showChats,
            })
          }
        >
          {ko ? "실행 먼저" : "Runs first"}
        </Button>
      </div>
      <ol className="divide-y">
        {draft.order.map((k, i) => (
          <li key={k} className="flex items-center gap-2 py-1">
            <span className="mr-auto">{labels[k]}</span>
            {k === "past" && (
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={draft.hidePast}
                  onChange={(e) => edit({ ...draft, hidePast: e.target.checked })}
                />
                {ko ? "숨기기" : "Hide"}
              </label>
            )}
            <Button
              size="compact"
              variant="ghost-muted"
              aria-label={labels[k] + (ko ? " 위로" : " up")}
              disabled={i === 0}
              onClick={() => move(i, -1)}
            >
              ↑
            </Button>
            <Button
              size="compact"
              variant="ghost-muted"
              aria-label={labels[k] + (ko ? " 아래로" : " down")}
              disabled={i === draft.order.length - 1}
              onClick={() => move(i, 1)}
            >
              ↓
            </Button>
          </li>
        ))}
      </ol>
      <label className="flex w-fit items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft.showChats}
          onChange={(e) => edit({ ...draft, showChats: e.target.checked })}
        />
        {ko
          ? "진행 중이거나 응답을 기다리는 대화 표시"
          : "Show active chats and chats waiting for you"}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <label className="mr-auto flex items-center gap-2">
          <input
            type="checkbox"
            checked={draft.compact}
            onChange={(e) => edit({ ...draft, compact: e.target.checked })}
          />
          {ko ? "제목만 간결하게 보기" : "Compact rows"}
        </label>
        <Button variant="outline" size="compact" onClick={() => onSave(layout)}>
          {ko ? "취소" : "Cancel"}
        </Button>
        <Button
          size="compact"
          onClick={() => {
            if (saveLayout(draft)) onSave(draft);
            else fail(true);
          }}
        >
          {ko ? "이 기기에 저장" : "Save on device"}
        </Button>
      </div>
      {failed && (
        <p role="alert">{ko ? "기기 저장 공간을 확인해 주세요." : "Check local storage."}</p>
      )}
    </div>
  );
}
