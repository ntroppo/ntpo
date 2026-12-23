import { NsisUpdater, Provider, type AppUpdater, type UpdateInfo } from "electron-updater";
import type { DownloadUpdateOptions } from "electron-updater/out/AppUpdater.js";
import type { ProviderRuntimeOptions } from "electron-updater/out/providers/Provider.js";
import {
  downloadQaInstaller,
  latestQaInstaller,
  type QaInstaller,
  verifyInstaller,
} from "../updates/windowsQa.ts";

// Keep the Electron NSIS cache, install and restart lifecycle. Private Actions archives
// need a fresh authenticated download, not a generic URL with an expiring token.
export function createWindowsQaUpdater() {
  const offers = new WeakMap<UpdateInfo, QaInstaller>();
  class QaProvider extends Provider<UpdateInfo> {
    private readonly updater: AppUpdater;
    constructor(_: unknown, updater: AppUpdater, runtime: ProviderRuntimeOptions) {
      super(runtime);
      this.updater = updater;
    }
    async getLatestVersion(): Promise<UpdateInfo> {
      const update = await latestQaInstaller(this.updater.currentVersion.version);
      const version = update?.version ?? this.updater.currentVersion.version;
      const path = "NTPO-" + version + "-x64.exe";
      const sha512 = update?.sha512 ?? "";
      const info = { version, path, sha512, files: [{ url: path, sha512 }], releaseDate: "" };
      if (update) offers.set(info, update);
      return info;
    }
    resolveFiles(info: UpdateInfo) {
      const update = offers.get(info);
      const file = info.files[0];
      if (!update || !file) throw new Error("No verified QA installer is available.");
      return [
        { url: new URL("https://github.com/ntroppo/ntpo/releases/tag/" + update.tag), info: file },
      ];
    }
  }
  class WindowsQaUpdater extends NsisUpdater {
    private verified: QaInstaller | undefined;
    protected override async doDownloadUpdate(options: DownloadUpdateOptions) {
      const { provider, info } = options.updateInfoAndProvider;
      const update = offers.get(info);
      const fileInfo = provider.resolveFiles(info)[0];
      if (!update || !fileInfo) throw new Error("Missing Windows QA build.");
      this.verified = update;
      return this.executeDownload({
        fileExtension: "exe",
        fileInfo,
        downloadUpdateOptions: options,
        task: async (path) => downloadQaInstaller(update, path),
      });
    }
    async verifyBeforeInstall() {
      if (!this.installerPath || !this.verified) throw new Error("Missing Windows QA download.");
      await verifyInstaller(this.installerPath, this.verified.sha512);
    }
  }
  return new WindowsQaUpdater({ provider: "custom", updateProvider: QaProvider });
}
