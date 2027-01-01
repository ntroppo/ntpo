import "~/index.css";
import type { DesktopBridge, DesktopUpdateState } from "@ntpo/contracts";
import { GTProvider, gtFallback } from "gt-react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, render, stubGlobal } from "../../../test/render";
import { initializeI18n } from "../../i18n/initializeI18n";
import korean from "../../i18n/translations/ko.json";
import { captureBoard } from "../../research/shell/researchBoard.testkit";
import chinese from "../../i18n/translations/zh.json";
import { clearDismissedDownloadFailure } from "../../state/desktopUpdate";
import { AboutVersionSection } from "../settings/AboutVersionSection";
import { ToastProvider } from "../ui/toast";
import { installLocalUpdate } from "../desktopUpdate.toast";
import { SidebarUpdatePill } from "./SidebarUpdatePill";
import type { UpdatePreStagingProgress } from "./updatePreStaging";

const mocks = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    update: null as DesktopUpdateState | null,
    providerUpdate: false,
    preStageProgress: null as UpdatePreStagingProgress | null,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    notify: () => {
      for (const listener of listeners) listener();
    },
  };
});
vi.mock(import("@ntpo/shared/ntpoFeatures"), async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    isNtpoFeatureEnabled: (feature) =>
      feature === "releaseUpdates" || original.isNtpoFeatureEnabled(feature),
  };
});

vi.mock("../../state/desktopUpdate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/desktopUpdate")>()),
  useDesktopUpdateState: (await import("react")).useSyncExternalStore.bind(
    null,
    mocks.subscribe,
    () => mocks.update,
  ),
}));

vi.mock("../../env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../env")>()),
  isElectron: true,
}));
vi.mock("./useUpdateEverything", async (original) => ({
  ...(await original<typeof import("./useUpdateEverything")>()),
  useUpdateEverything: () => ({
    hasUpdates: mocks.providerUpdate,
    remote: { providers: mocks.providerUpdate, servers: false },
    counts: { app: 1, runtimes: Number(mocks.providerUpdate) },
  }),
}));
vi.mock("./updatePreStaging", async (original) => {
  const { useSyncExternalStore } = await import("react");
  return {
    ...(await original<typeof import("./updatePreStaging")>()),
    useUpdatePreStaging: (downloadedVersion: string | null) => {
      const progress = useSyncExternalStore(mocks.subscribe, () => mocks.preStageProgress);
      return downloadedVersion !== null && progress?.version === downloadedVersion
        ? progress
        : null;
    },
  };
});

function availableUpdate(releaseNotes: DesktopUpdateState["releaseNotes"]): DesktopUpdateState {
  return {
    installPolicy: "restart-when-idle",
    pendingRestartReason: null,
    pendingUpdate: null,
    recoveryStatus: null,
    enabled: true,
    status: "available",
    channel: "latest",
    currentVersion: "0.0.50-preview.1",
    hostArch: "arm64",
    appArch: "arm64",
    runningUnderArm64Translation: false,
    availableVersion: "0.0.50-preview.2",
    downloadedVersion: null,
    releaseNotes,
    omittedReleaseCount: 0,
    downloadPercent: null,
    checkedAt: null,
    message: null,
    errorContext: null,
    canRetry: false,
  };
}

const RELEASE_NOTES: DesktopUpdateState["releaseNotes"] = [
  { version: "0.0.50-preview.2", items: ["Faster sidebar."], totalItems: 1 },
];

function setup(
  update: DesktopUpdateState | null,
  preStageProgress: UpdatePreStagingProgress | null = null,
) {
  mocks.update = update;
  mocks.providerUpdate = false;
  mocks.preStageProgress = preStageProgress;
}

function publishPreStage(preStageProgress: UpdatePreStagingProgress | null) {
  return act(() => {
    mocks.preStageProgress = preStageProgress;
    mocks.notify();
  });
}

function publish(update: DesktopUpdateState | null) {
  return act(() => {
    if (update) clearDismissedDownloadFailure(update);
    mocks.update = update;
    mocks.notify();
  });
}

const releaseNotes = () => document.querySelector('[aria-label="Update release notes"]');

describe("manual desktop update checks", () => {
  const current: DesktopUpdateState = {
    ...availableUpdate([]),
    status: "up-to-date",
    channel: "latest",
    currentVersion: "0.1.14",
    availableVersion: null,
    checkedAt: "2026-11-27T03:00:00Z",
  };
  const checking: DesktopUpdateState = {
    ...current,
    status: "checking",
    checkedAt: "2026-11-27T03:10:00Z",
  };
  const complete = { ...current, checkedAt: "2026-11-27T03:10:03Z" };

  function renderEntries(locale: "en" | "zh" = "en") {
    setup(current);
    return render(
      <GTProvider locale={locale} translations={{ en: {}, zh: chinese }}>
        <ToastProvider>
          <SidebarUpdatePill placement="rail" />
          <AboutVersionSection />
        </ToastProvider>
      </GTProvider>,
    );
  }

  function stubUpdater(checkForUpdate: DesktopBridge["checkForUpdate"]) {
    return stubGlobal("desktopBridge", {
      getLocalEnvironmentBootstraps: () => [],
      checkForUpdate,
      getUpdateState: async () => mocks.update!,
      onUpdateState: (listener: (state: DesktopUpdateState) => void) =>
        mocks.subscribe(() => {
          if (mocks.update) listener(mocks.update);
        }),
    });
  }

  function expectToastDescription(text: string) {
    return vi.waitFor(() =>
      expect(document.querySelector('[data-slot="toast-description"]')?.textContent).toBe(text),
    );
  }

  it.each(["reply", "late event", "early event"] as const)(
    "confirms a manual check completed via %s",
    async (via) => {
      const reply = Promise.withResolvers<Awaited<ReturnType<DesktopBridge["checkForUpdate"]>>>();
      const checkForUpdate = vi.fn(() => reply.promise);
      using _bridge = stubUpdater(checkForUpdate);
      await using screen = await renderEntries();
      await publish({ ...current });
      const descriptions = () => document.querySelectorAll('[data-slot="toast-description"]');
      expect(descriptions()).toHaveLength(0);

      const button = screen.getByRole("button", { name: "Up to Date", exact: true });
      const trigger = button.element();
      await button.click();
      expect(checkForUpdate).toHaveBeenCalledTimes(1);
      expect(trigger.hasAttribute("disabled")).toBe(true);
      if (via === "early event") await publish(complete);
      await act(() =>
        reply.resolve({ checked: true, state: via === "reply" ? complete : checking }),
      );
      if (via === "late event") {
        expect(descriptions()).toHaveLength(0);
        await publish(complete);
      }
      await expect
        .element(page.getByRole("heading", { name: "ntpo 0.1.14", exact: true }))
        .toBeVisible();
      await expectToastDescription("Up to date");
      await publish(complete);
      expect(descriptions()).toHaveLength(1);
    },
  );

  it("confirms a check in Chinese from Settings", async () => {
    const label = "已是最新版本";
    using _bridge = stubUpdater(async () => ({
      checked: true,
      state: {
        ...complete,
        installationNotice: "Administrator permissions required for installation.",
      },
    }));
    await using screen = await renderEntries("zh");
    await screen.getByRole("button", { name: label, exact: true }).click();
    await expectToastDescription("已是最新版本");
  });

  it.each(["rail", "footer"] as const)(
    "keeps %s empty until an update is detected",
    async (placement) => {
      setup(null);
      await using screen = await render(<SidebarUpdatePill placement={placement} />);
      const button = () => screen.getByRole("button").query();
      for (const state of [
        current,
        checking,
        complete,
        { ...current, status: "error", errorContext: "check" },
        { ...current, status: "disabled", enabled: false },
      ] as const) {
        await publish(state);
        expect(button()).toBeNull();
      }
      await publish(availableUpdate([]));
      expect(button()).not.toBeNull();
      expect(document.querySelector("aside[aria-label]")).toBeNull();
      await publish(complete);
      expect(button()).toBeNull();
    },
  );

  it("ignores an old snapshot until the check completes", async () => {
    const read = vi.fn(async () => current);
    using _bridge = stubGlobal("desktopBridge", {
      getLocalEnvironmentBootstraps: () => [],
      checkForUpdate: async () => ({ checked: true, state: checking }),
      getUpdateState: read,
      onUpdateState: (listener: (state: DesktopUpdateState) => void) =>
        mocks.subscribe(() => listener(mocks.update!)),
    });
    await using screen = await renderEntries();
    const button = screen.getByRole("button", { name: "Up to Date", exact: true });
    await button.click();
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(document.querySelector('[data-slot="toast-description"]')).toBeNull();
    await publish(complete);
    await expectToastDescription("Up to date");
  });

  it.each(["refused", "rejected"])("reports a %s check from settings", async (reason) => {
    const message = "Update service unavailable";
    using _bridge = stubUpdater(async () => {
      if (reason === "rejected") throw new Error(message);
      return { checked: false, state: { ...current, enabled: false, message } };
    });
    await using screen = await renderEntries();
    await screen.getByRole("button", { name: "Up to Date", exact: true }).click();
    await expectToastDescription(message);
  });

  it("offers a manual check result in the rail and in Settings without covering the sidebar", async () => {
    const available: DesktopUpdateState = {
      ...complete,
      status: "available",
      availableVersion: "0.1.15",
    };
    using _bridge = stubGlobal("desktopBridge", {
      getLocalEnvironmentBootstraps: () => [],
      checkForUpdate: async () => ({ checked: true, state: available }),
    });
    await using screen = await renderEntries();
    await screen.getByRole("button", { name: "Up to Date", exact: true }).click();
    await publish(available);
    await expect.element(page.getByRole("button", { name: /ready to download/ })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Update and Restart" })).toBeVisible();
    expect(document.querySelector("aside[aria-label]")).toBeNull();
    expect(document.querySelector('[data-slot="toast-description"]')).toBeNull();
  });

  it.each([false, true])(
    "downloads only ntpo from a background offer with provider updates = %s",
    async (providerUpdate) => {
      setup(current);
      mocks.providerUpdate = providerUpdate;
      const offer: DesktopUpdateState = {
        ...current,
        installPolicy: "paused",
        status: "available",
        availableVersion: "0.1.15",
      };
      const downloading: DesktopUpdateState = {
        ...offer,
        status: "downloading",
        downloadPercent: 42,
      };
      const checkForUpdate = vi.fn();
      const downloadUpdate = vi.fn(async () => ({
        accepted: true,
        completed: false,
        state: downloading,
      }));
      const installUpdate = vi.fn();
      using _bridge = stubGlobal("desktopBridge", {
        getLocalEnvironmentBootstraps: () => [],
        checkForUpdate,
        downloadUpdate,
        installUpdate,
      });
      await using screen = await render(<SidebarUpdatePill placement="rail" />);
      await publish(checking);
      await publish(offer);
      const button = screen.getByRole("button", { name: /ready to download/ });
      await expect.element(button).toBeVisible();
      expect(document.querySelector("aside[aria-label]")).toBeNull();
      if (providerUpdate)
        await expect
          .element(screen.getByRole("button", { name: /Update everything/ }))
          .toBeVisible();
      expect(downloadUpdate).not.toHaveBeenCalled();
      await button.click();
      await vi.waitFor(() => expect(downloadUpdate).toHaveBeenCalledTimes(1));
      expect(checkForUpdate).not.toHaveBeenCalled();
      await publish(downloading);
      await expect
        .element(screen.getByRole("button", { name: /Downloading update \(42%\)/ }))
        .toHaveAttribute("aria-disabled", "true");
      await publish({ ...offer, status: "downloaded", downloadedVersion: offer.availableVersion });
      await expect
        .element(screen.getByRole("button", { name: /Click to restart and install/ }))
        .toBeVisible();
      expect(installUpdate).not.toHaveBeenCalled();
    },
  );

  it.each(["rail", "prepared"] as const)(
    "installs once after an explicit %s action without a download popup",
    async (source) => {
      const offer = {
        ...current,
        status: "available",
        installPolicy: "paused",
        availableVersion: "1.2.4",
      } as const;
      const ready = {
        ...offer,
        status: "downloaded",
        downloadedVersion: offer.availableVersion,
      } as const;
      setup(source === "prepared" ? ready : offer);
      const transfer =
        Promise.withResolvers<Awaited<ReturnType<DesktopBridge["downloadUpdate"]>>>();
      const downloadUpdate = vi.fn(() => transfer.promise);
      const installUpdate = vi.fn(async () => ({ accepted: true, completed: true, state: ready }));
      using _bridge = stubGlobal("desktopBridge", {
        getLocalEnvironmentBootstraps: () => [],
        downloadUpdate,
        installUpdate,
        onUpdateState: () => () => {},
      });
      await using screen = await render(<SidebarUpdatePill placement="rail" />);
      const notice = page.getByRole("complementary", { name: "Update available" });
      expect(installUpdate).not.toHaveBeenCalled();
      if (source === "prepared") {
        await expect.element(notice).not.toBeInTheDocument();
        await screen.getByRole("button", { name: /Click to restart and install/ }).click();
        expect(downloadUpdate).not.toHaveBeenCalled();
      } else {
        const button = screen.getByRole("button", { name: /ready to download/ });
        await button.click();
        await publish({ ...offer, status: "downloading", downloadPercent: 42 });
        await expect.element(notice).not.toBeInTheDocument();
        await expect
          .element(screen.getByRole("button", { name: /Downloading update \(42%\)/ }))
          .toBeVisible();
        await publish(ready);
        expect(notice.query()).toBeNull();
        expect(installUpdate).not.toHaveBeenCalled();
        await act(() => transfer.resolve({ accepted: true, completed: true, state: ready }));
        expect(downloadUpdate).toHaveBeenCalledOnce();
      }
      await vi.waitFor(() => expect(installUpdate).toHaveBeenCalledOnce());
      expect(notice.query()).toBeNull();
    },
  );

  it("keeps Settings locked during the sidebar download and lets the user review a changed offer", async () => {
    const offer: DesktopUpdateState = {
      ...current,
      status: "available",
      availableVersion: "1.2.4",
    };
    const newer: DesktopUpdateState = {
      ...offer,
      status: "downloaded",
      availableVersion: "1.2.5",
      downloadedVersion: "1.2.5",
    };
    const transfer = Promise.withResolvers<Awaited<ReturnType<DesktopBridge["downloadUpdate"]>>>();
    const installUpdate = vi.fn();
    using _bridge = stubGlobal("desktopBridge", {
      getLocalEnvironmentBootstraps: () => [],
      downloadUpdate: () => transfer.promise,
      installUpdate,
      onUpdateState: () => () => {},
    });
    await using screen = await renderEntries();
    await publish(offer);
    await screen.getByRole("button", { name: /ready to download/ }).click();
    const settings = screen.getByRole("button", { name: "Update and Restart", exact: true });
    await expect.element(settings).toBeDisabled();
    await publish(newer);
    await act(() => transfer.resolve({ accepted: true, completed: true, state: newer }));
    await expect.element(settings).toBeEnabled();
    await expect
      .element(screen.getByRole("button", { name: /Click to restart and install/ }))
      .toBeVisible();
    expect(page.getByText("Update downloaded", { exact: true }).query()).toBeNull();
    expect(document.querySelector("aside[aria-label]")).toBeNull();
    expect(installUpdate).not.toHaveBeenCalled();
  });

  it("shows the error when an accepted check fails", async () => {
    const message = "The update service is offline.";
    using _bridge = stubGlobal("desktopBridge", {
      getLocalEnvironmentBootstraps: () => [],
      checkForUpdate: async () => ({
        checked: true,
        state: { ...complete, status: "error", errorContext: "check", message },
      }),
    });
    await using screen = await renderEntries();
    await screen.getByRole("button", { name: "Up to Date", exact: true }).click();
    await expect.element(page.getByText(message, { exact: true })).toBeVisible();
  });
});

describe("SidebarUpdatePill release notes", () => {
  it("keeps download progress in Settings without a completion popup on narrow screens", async () => {
    const currentVersion = "0.1.3-preview.20261220.50567721610";
    const availableVersion = "0.1.3-preview.20261220.50574186953";
    const offer = { ...availableUpdate([]), currentVersion, availableVersion };
    const downloading = { ...offer, status: "downloading" } as const;
    setup({ ...offer, availableVersion: null, status: "idle" });
    const download = Promise.withResolvers<Awaited<ReturnType<DesktopBridge["downloadUpdate"]>>>();
    using write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    using _bridge = stubGlobal("desktopBridge", {
      getLocalEnvironmentBootstraps: () => [],
      checkForUpdate: async () => ({ checked: true, state: offer }),
      downloadUpdate: () => download.promise,
      onUpdateState: () => () => {},
    });
    await page.viewport(724, 410);
    document.documentElement.classList.add("dark");
    try {
      await using _screen = await render(
        <GTProvider locale="ko" translations={{ en: {}, ko: korean }}>
          <ToastProvider>
            <div className="mx-6 mt-6 rounded-xl border bg-card">
              <AboutVersionSection />
            </div>
            <div className="fixed bottom-3 left-3">
              <SidebarUpdatePill placement="rail" />
            </div>
          </ToastProvider>
        </GTProvider>,
      );
      await captureBoard("check");
      const versionButton = page.getByRole("button", { name: "앱 버전" });
      await versionButton.click();
      await page.getByRole("button", { name: "버전 복사 " + currentVersion }).click();
      expect(write).toHaveBeenCalledWith(currentVersion);
      await versionButton.click();
      await publish({ ...offer, status: "checking", availableVersion: null });
      await captureBoard("checking");
      await publish(offer);
      await captureBoard("offer");
      await publish({ ...downloading, downloadPercent: 0 });
      await captureBoard("zero");
      await publish({ ...downloading, downloadPercent: 42.8 });
      await captureBoard("downloading");
      const notice = () => document.querySelector("aside[aria-label]");
      const bar = () => document.querySelector('[role="progressbar"]');
      expect(notice()).toBeNull();
      expect(bar()?.getAttribute("aria-valuenow")).toBe("42");
      await publish({ ...downloading, downloadPercent: 0 });
      expect(bar()?.getAttribute("aria-valuenow")).toBe("0");
      await publish(downloading);
      expect(bar()?.hasAttribute("aria-valuenow")).toBe(false);
      expect(notice()).toBeNull();
      await page.viewport(320, 510);
      await captureBoard("narrow");
      await publish({ ...offer, status: "downloaded", downloadedVersion: availableVersion });
      expect(notice()).toBeNull();
      expect(page.getByText("업데이트 다운로드 완료").query()).toBeNull();
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
      await captureBoard("builds");
      await page.viewport(724, 410);
      await publish(offer);
      await page.getByRole("button", { name: "업데이트 및 재시작", exact: true }).click();
      await publish({ ...downloading, downloadPercent: 42 });
      expect(notice()).toBeNull();
      await captureBoard("restart");
      document.documentElement.classList.remove("dark");
      await captureBoard("light");
      await act(() => download.resolve({ accepted: true, completed: false, state: offer }));
      await publish({ ...downloading, downloadPercent: 0 });
      expect(notice()).toBeNull();
    } finally {
      await initializeI18n(() => {});
      document.documentElement.classList.remove("dark");
      await page.viewport(1024, 768);
    }
  });
  it("keeps offers quiet and surfaces a subsequent download failure", async () => {
    const update = availableUpdate([]);
    setup(update);
    await using _screen = await render(<SidebarUpdatePill />);
    const notice = () => document.querySelector('aside[aria-label="Update available"]');
    const versionChange = `${update.currentVersion}→${update.availableVersion}`;
    expect(notice()).toBeNull();
    await publish({ ...update, status: "downloading", downloadPercent: 80 });
    expect(notice()).toBeNull();
    await publish({ ...update, errorContext: "download", canRetry: true });
    expect(notice()?.textContent).toContain("Retry");
    expect(notice()?.textContent).toContain("will restart");
    expect(notice()?.textContent).toContain(versionChange);
  });

  it("shows each new failure after a dismissed retry without reopening the offer (#3808)", async () => {
    const update = availableUpdate([]);
    const failure = {
      ...update,
      errorContext: "download" as const,
      canRetry: true,
      message: "offline",
    };
    setup(failure);
    await using _screen = await render(<SidebarUpdatePill />);
    const notice = () => document.querySelector('aside[aria-label="Update available"]');
    expect(notice()?.textContent).toContain("Retry");
    await userEvent.click(notice()!.querySelector('button[aria-label="Close"]')!);
    await publish({ ...update, status: "downloading", downloadPercent: 20 });
    expect(notice()).toBeNull();
    await publish(failure);
    expect(notice()?.textContent).toContain("Retry");
  });

  it("keeps a dismissed failure hidden across remounts until a new failure", async () => {
    sessionStorage.removeItem("desktop-update-failure-dismissed");
    const update = availableUpdate([]);
    const failure = { ...update, errorContext: "download" as const, canRetry: true };
    setup(failure);
    const notice = () => document.querySelector('aside[aria-label="Update available"]');
    {
      await using _screen = await render(<SidebarUpdatePill />);
      expect(notice()?.textContent).toContain("Retry");
      await userEvent.click(notice()!.querySelector('button[aria-label="Close"]')!);
      expect(notice()).toBeNull();
    }
    {
      await using _screen = await render(<SidebarUpdatePill />);
      expect(notice()).toBeNull();
      await publish({ ...update, status: "downloading", downloadPercent: 20 });
      await publish(failure);
      expect(notice()?.textContent).toContain("Retry");
      await userEvent.click(notice()!.querySelector('button[aria-label="Close"]')!);
    }
    await publish({ ...update, status: "downloading", downloadPercent: 20 });
    await publish(failure);
    {
      await using _screen = await render(<SidebarUpdatePill />);
      expect(notice()?.textContent).toContain("Retry");
    }
    sessionStorage.removeItem("desktop-update-failure-dismissed");
  });

  it("closes when the release notes stop applying", async () => {
    setup(availableUpdate(RELEASE_NOTES));
    await using _screen = await render(<SidebarUpdatePill />);
    await userEvent.tab();
    await vi.waitFor(() => expect(releaseNotes()).not.toBeNull());

    await publish(availableUpdate([]));
    await vi.waitFor(() => expect(releaseNotes()).toBeNull());
  });

  it("opens when release notes arrive while the trigger has keyboard focus", async () => {
    setup(availableUpdate([]));
    await using _screen = await render(<SidebarUpdatePill />);
    await userEvent.tab();
    expect(releaseNotes()).toBeNull();

    await publish(availableUpdate(RELEASE_NOTES));
    await vi.waitFor(() => expect(releaseNotes()).not.toBeNull());
  });

  it("shows pre-staging progress on a downloaded update without blocking restart and hides it when total is 0", async () => {
    const downloaded: DesktopUpdateState = {
      ...availableUpdate([]),
      status: "downloaded",
      downloadedVersion: "0.0.50-preview.2",
    };
    setup(downloaded, {
      version: "0.0.50-preview.2",
      total: 0,
      prepared: 0,
      failed: 0,
      inFlight: 0,
    });
    await using _screen = await render(<SidebarUpdatePill />);
    const notice = () => document.querySelector('aside[aria-label="Update available"]');
    expect(notice()).toBeNull();
    const restartButton = page.getByRole("button", { name: /Click to restart and install/ });
    await userEvent.hover(restartButton);
    const tooltip = () => document.querySelector('[data-slot="tooltip-popup"]')?.textContent;
    await vi.waitFor(() => expect(tooltip()).toContain("Click to restart and install"));
    expect(tooltip()).not.toContain("prepared");

    await publishPreStage({
      version: "0.0.50-preview.2",
      total: 3,
      prepared: 1,
      failed: 0,
      inFlight: 2,
    });
    await vi.waitFor(() => expect(tooltip()).toContain("1/3 hosts prepared"));
    await expect.element(restartButton).toBeEnabled();
    expect(notice()).toBeNull();

    await publishPreStage({
      version: "0.0.50-preview.2",
      total: 3,
      prepared: 3,
      failed: 0,
      inFlight: 0,
    });
    await vi.waitFor(() => expect(tooltip()).toContain("3/3 hosts prepared"));
    expect(notice()).toBeNull();
  });
});

it("reports a refused install refresh timeout as an error", async () => {
  const message = "Desktop update check did not finish within 2 minutes.";
  const bridge = {
    onUpdateState: () => () => {},
    installUpdate: async () => ({
      accepted: false,
      completed: false,
      state: {
        ...availableUpdate([]),
        status: "downloaded",
        downloadedVersion: "0.0.50-preview.2",
        errorContext: "install",
        canRetry: true,
        message,
      },
    }),
  } satisfies Pick<DesktopBridge, "installUpdate" | "onUpdateState">;
  const reportError = vi.fn();
  expect(
    await installLocalUpdate(bridge as unknown as DesktopBridge, gtFallback, reportError),
  ).toBe(false);
  expect(reportError).toHaveBeenCalledExactlyOnceWith("Could not install update", message);
});
