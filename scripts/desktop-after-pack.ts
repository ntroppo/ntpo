// @effect-diagnostics nodeBuiltinImport:off - electron-builder invokes this hook outside Effect.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { removeSharedWriteAccess } from "./linux-after-pack.ts";
import macAfterPack from "./mac-after-pack.ts";
import prepareServerCompileCache from "./prepare-server-compile-cache.cjs";

export default async function desktopAfterPack(
  context: Parameters<typeof macAfterPack>[0] & {
    readonly arch: number;
    readonly packager: {
      readonly appInfo: { readonly productFilename: string };
      readonly executableName: string;
    };
  },
): Promise<void> {
  if (context.electronPlatformName === "darwin") await macAfterPack(context);
  if (context.electronPlatformName === "linux") await removeSharedWriteAccess(context.appOutDir);
  if (context.electronPlatformName === "win32" && process.env.NTPO_WINDOWS_QA_UPDATES === "1") {
    await NodeFSP.writeFile(
      NodePath.join(context.appOutDir, "resources", "app-update.yml"),
      "provider: ntpo-windows-qa\nupdaterCacheDirName: ntpo-windows-qa-updater\n",
      { flag: "wx" },
    );
  }
  await prepareServerCompileCache(context);
}
