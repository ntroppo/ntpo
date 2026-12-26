import type { ScopedThreadRef } from "@ntpo/contracts";
import { useState } from "react";

import { useAssetUrlRefresh } from "~/assets/assetUrls";
import { downloadRemoteResultFile } from "./remoteResultFileFetch";
import type { RemoteResultFileEntry } from "./remoteResultFilesModel";

export function useRemoteResultDownload(
  file: RemoteResultFileEntry,
  threadRef: ScopedThreadRef,
  ko: boolean,
) {
  const [saving, setSaving] = useState(false);
  const refreshUrl = useAssetUrlRefresh(threadRef.environmentId, {
    _tag: "workspace-file",
    threadId: threadRef.threadId,
    path: file.path,
    disposition: "attachment",
  });
  const save = () => {
    setSaving(true);
    void downloadRemoteResultFile(refreshUrl, file.name, ko).finally(() => setSaving(false));
  };
  return { saving, save };
}
