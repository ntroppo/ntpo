import type { DesktopUpdateState } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";

import { render, stubGlobal } from "../../../test/render";
import { ToastProvider } from "../ui/toast";
import { AboutVersionSection } from "./AboutVersionSection";

const available: DesktopUpdateState = {
  installPolicy: "restart-when-idle",
  pendingRestartReason: null,
  pendingUpdate: null,
  recoveryStatus: null,
  enabled: true,
  status: "available",
  channel: "latest",
  currentVersion: "1.2.3",
  hostArch: "arm64",
  appArch: "arm64",
  runningUnderArm64Translation: false,
  availableVersion: "1.2.4",
  downloadedVersion: null,
  releaseNotes: [],
  omittedReleaseCount: 0,
  downloadPercent: null,
  checkedAt: null,
  message: null,
  errorContext: null,
  canRetry: false,
};

vi.mock("../../state/desktopUpdate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/desktopUpdate")>()),
  useDesktopUpdateState: () => available,
}));

it.each([true, false])(
  "updates the desktop in one click only after a completed download (%s)",
  async (completed) => {
    const state = { ...available, status: "downloaded", downloadedVersion: "1.2.4" } as const;
    const downloadUpdate = vi.fn(async () => ({ accepted: true, completed, state }));
    const installUpdate = vi.fn(async () => ({ accepted: true, completed: true, state }));
    using _bridge = stubGlobal("desktopBridge", {
      downloadUpdate,
      installUpdate,
      onUpdateState: () => () => {},
      setUpdateInstallPolicy: async () => available,
    });
    await using screen = await render(
      <ToastProvider>
        <AboutVersionSection />
      </ToastProvider>,
    );
    await screen.getByRole("button", { name: "Update and Restart" }).click();
    expect(downloadUpdate).toHaveBeenCalledOnce();
    expect(installUpdate).toHaveBeenCalledTimes(completed ? 1 : 0);
  },
);
