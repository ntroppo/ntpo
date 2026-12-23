import type { useGT } from "gt-react";

// The server stores these run notices in English; show them in the reader's language.
export function localizeServerNotice(text: string, gt: ReturnType<typeof useGT>): string {
  switch (text) {
    case "Cancelled because the server shut down before the provider work completed.":
      return gt("Cancelled because the server shut down before the provider work completed.");
    case "Cancelled because the server restarted before the provider work completed.":
      return gt("Cancelled because the server restarted before the provider work completed.");
    default:
      return text;
  }
}
