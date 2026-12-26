import { readFilePreviewResponse } from "@ntpo/client-runtime/file-preview";
import { FILE_TEXT_PREVIEW_MAX_BYTES } from "@ntpo/shared/filePreview";

import { downloadMedia } from "~/components/media/mediaContent";
import { toastManager } from "../ui/toast";
import { RESULT_PREVIEW_MAX_BYTES } from "./remoteResultFilesModel";

export type RemoteTextPreviewResult =
  | { readonly kind: "text"; readonly text: string; readonly truncated: boolean }
  | { readonly kind: "too-large"; readonly sizeBytes: number }
  | { readonly kind: "missing" }
  | { readonly kind: "binary" }
  | { readonly kind: "error"; readonly message: string };

/** Resolves to whether the browser received the file. A failure is already shown as a toast. */
export async function downloadRemoteResultFile(
  refreshUrl: () => Promise<string | null>,
  fileName: string,
  ko: boolean,
): Promise<boolean> {
  try {
    const url = await refreshUrl();
    if (url === null) throw new Error("The environment is not connected.");
    await downloadMedia(url, fileName);
    return true;
  } catch {
    toastManager.add({
      type: "error",
      title: ko ? `${fileName} 파일을 저장하지 못했어요` : `Could not save ${fileName}`,
      description: ko
        ? "파일이 이동되거나 삭제되었을 수 있어요. 서버 연결을 확인한 뒤 다시 시도해 주세요."
        : "The file may have been moved or deleted. Check the connection, then try again.",
    });
    return false;
  }
}

/** Drops bytes through the first newline: a tail can start inside a line, or inside a character. */
function skipPartialLine() {
  let started = false;
  return new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      if (started) {
        controller.enqueue(chunk);
        return;
      }
      const newline = chunk.indexOf(0x0a);
      if (newline < 0) return;
      started = true;
      controller.enqueue(chunk.subarray(newline + 1));
    },
  });
}

const cancelBody = (response: Response) => void response.body?.cancel().catch(() => undefined);

/** `tail` reads the end of a file over the text limit instead of its beginning. */
export async function loadRemoteTextPreview(
  url: string,
  signal: AbortSignal,
  ko: boolean,
  options: { readonly tail?: boolean } = {},
): Promise<RemoteTextPreviewResult> {
  // A range turns off compression, which would hide the size. An open-ended one needs no CORS preflight.
  const read = (range: string) =>
    fetch(url, { signal, cache: "no-store", headers: { Range: `bytes=${range}` } });
  const failed: RemoteTextPreviewResult = {
    kind: "error",
    message: ko
      ? "파일을 불러오지 못했어요. 서버 연결을 확인한 뒤 다시 시도해 주세요."
      : "Could not load this file. Check the connection, then try again.",
  };
  try {
    const response = await read("0-");
    // No byte satisfies a range from zero only when the file is empty.
    if (response.status === 416) return { kind: "text", text: "", truncated: false };
    if (!response.ok) {
      cancelBody(response);
      return response.status === 404 ? { kind: "missing" } : failed;
    }
    const sizeBytes = Number(response.headers.get("Content-Length") ?? 0);
    if (sizeBytes > RESULT_PREVIEW_MAX_BYTES) {
      cancelBody(response);
      return { kind: "too-large", sizeBytes };
    }
    if (options.tail && sizeBytes > FILE_TEXT_PREVIEW_MAX_BYTES) {
      cancelBody(response);
      const tail = await read(`${sizeBytes - FILE_TEXT_PREVIEW_MAX_BYTES}-${sizeBytes - 1}`);
      if (tail.status !== 206 || tail.body === null) {
        cancelBody(tail);
        return failed;
      }
      const body = tail.body.pipeThrough(skipPartialLine());
      const { text } = await readFilePreviewResponse({ ok: true, body }, signal);
      return { kind: "text", text, truncated: true };
    }
    const { text, truncated } = await readFilePreviewResponse(response, signal);
    return { kind: "text", text, truncated };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "";
    // decodeFilePreviewText reports both cases as plain errors.
    return /binary data|not UTF-8/.test(message) ? { kind: "binary" } : failed;
  }
}
