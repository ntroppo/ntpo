import { useRef, useState, useSyncExternalStore } from "react";
import { Button } from "../ui/button";
import { useResearchLocale } from "~/research/i18n";

export function botPictureKey(environmentId: string, threadId: string) {
  return "ntpo:bot-picture:v1:" + JSON.stringify([environmentId, threadId]);
}
const changed = "ntpo-bot-picture-change";
function subscribe(refresh: () => void) {
  window.addEventListener(changed, refresh);
  window.addEventListener("storage", refresh);
  return () => {
    window.removeEventListener(changed, refresh);
    window.removeEventListener("storage", refresh);
  };
}
export function useBotPicture(key: string | undefined) {
  return useSyncExternalStore(
    subscribe,
    () => {
      if (!key) return null;
      try {
        const data = localStorage.getItem(key);
        return data &&
          data.length < 65536 &&
          /^data:image\/(webp|png);base64,[a-zA-Z0-9+/]+=*$/.test(data)
          ? data
          : null;
      } catch {
        return null;
      }
    },
    () => null,
  );
}

// Only the small raster preview is retained. The original file never enters the profile request.
async function thumbnail(file: File) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024)
    throw new Error();
  const image = await createImageBitmap(file);
  try {
    const edge = Math.min(image.width, image.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 96;
    const context = canvas.getContext("2d");
    if (!edge || !context) throw new Error();
    context.drawImage(
      image,
      (image.width - edge) / 2,
      (image.height - edge) / 2,
      edge,
      edge,
      0,
      0,
      96,
      96,
    );
    return canvas.toDataURL("image/webp", 0.9);
  } finally {
    image.close();
  }
}

export function BotPicture({ photoKey }: { photoKey: string }) {
  const ko = useResearchLocale() === "ko";
  const input = useRef<HTMLInputElement>(null);
  const saved = useBotPicture(photoKey);
  const [preview, set] = useState<string | null>(null);
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const choose = ko ? "그림 선택" : "Choose picture";
  const pick = async (file: File) => {
    wait(true);
    fail("");
    set(null);
    try {
      set(await thumbnail(file));
    } catch {
      fail(
        ko
          ? "5MB 이하의 PNG, JPG, WebP 이미지를 선택해 주세요."
          : "Choose a PNG, JPEG or WebP image up to 5 MB.",
      );
    } finally {
      wait(false);
    }
  };
  const apply = (value: string | null) => {
    try {
      if (value) localStorage.setItem(photoKey, value);
      else localStorage.removeItem(photoKey);
      window.dispatchEvent(new Event(changed));
      set(null);
      fail("");
    } catch {
      fail(ko ? "이 기기에 저장하지 못했어요." : "Could not save on this device.");
    }
  };
  const photo = preview ?? saved;
  return (
    <div className="space-y-1.5">
      <p className="text-sm">
        {ko ? "프로필 사진 · 이 기기에서만" : "Profile picture · this device only"}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {photo && (
          <img
            alt={
              preview
                ? ko
                  ? "사진 미리보기"
                  : "Picture preview"
                : ko
                  ? "현재 사진"
                  : "Current picture"
            }
            src={photo}
            className="size-10 rounded-full object-cover"
          />
        )}
        <input
          ref={input}
          type="file"
          hidden
          aria-label={choose}
          accept="image/png,image/jpeg,image/webp"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void pick(file);
          }}
        />
        <Button
          disabled={busy}
          type="button"
          variant="outline"
          size="compact"
          onClick={() => input.current?.click()}
        >
          {choose}
        </Button>
        {preview && (
          <Button type="button" size="compact" onClick={() => apply(preview)}>
            {ko ? "사진 적용" : "Apply picture"}
          </Button>
        )}
        {(preview || saved) && (
          <Button
            type="button"
            variant="ghost"
            size="compact"
            disabled={busy}
            onClick={() => (preview ? set(null) : apply(null))}
          >
            {preview
              ? ko
                ? "선택 취소"
                : "Discard preview"
              : ko
                ? "사진 초기화"
                : "Reset picture"}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {ko
          ? "사진 적용 즉시 반영돼요. 서버에 올리지 않아요."
          : "Applies immediately on this device. No upload."}
      </p>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
