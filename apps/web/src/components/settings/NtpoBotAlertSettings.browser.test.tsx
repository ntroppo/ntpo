import "~/index.css";
import { EnvironmentId, type ServerSettings } from "@ntpo/contracts";
import { GTProvider, getTranslationsSnapshot } from "gt-react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render, stubGlobal } from "../../../test/render";
import { initializeI18n } from "~/i18n/initializeI18n";
import { researchLocaleScope } from "~/research/harness.testkit";
import { captureBoard } from "~/research/shell/researchBoard.testkit";
import { NtpoBotAlertSettings } from "./NtpoBotAlertSettings";

const id = EnvironmentId.make("lab");
const save = vi.fn();
type Preferences = Pick<ServerSettings, "ntpoBotAlerts" | "ntpoBotResultsOnly">;
const server = {
  supports: true,
  writable: true,
  settings: { ntpoBotAlerts: "needs_you_and_results" } as Preferences,
};

function serverScope() {
  server.supports = true;
  server.writable = true;
  server.settings = { ntpoBotAlerts: "needs_you_and_results" };
  save.mockReset().mockImplementation(async (patch: Preferences) => {
    server.settings = { ...server.settings, ...patch };
    return true;
  });
  return { [Symbol.dispose]: () => save.mockReset() };
}

vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironments: (() => ({
    environments: [
      {
        environmentId: id,
        label: "Lab",
        connection: { phase: "connected" },
        serverConfig: {
          environment: {
            capabilities: { ntpoBotAttention: true, ntpoBotResultsOnly: server.supports },
          },
        },
      },
    ],
  })) as never,
  usePrimaryEnvironment: () => null,
  usePrimaryEnvironmentId: () => null,
}));
vi.mock(import("../ntpoBot/useNtpoBotModel"), () => ({
  useNtpoBotModel: (() => ({
    settings: server.settings,
    allowed: server.writable,
    save,
    message: null,
  })) as never,
}));
vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useOptionalSettingsScope: () => null,
}));

it.each(["ko", "en"] as const)(
  "changes only the device research alert preference in %s",
  async (locale) => {
    initializeI18n(() => {});
    using _server = serverScope();
    using _locale = researchLocaleScope(locale);
    const ko = locale === "ko";
    const translations = await getTranslationsSnapshot(locale);
    const storage = new Map<string, string>([["ntpo:study-approval-notifications:v1", "on"]]);
    const requestPermission = vi.fn();
    const dark = document.documentElement.classList.contains("dark");
    try {
      vi.stubGlobal("Notification", { permission: "granted", requestPermission });
      vi.stubGlobal("localStorage", {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      });
      await page.viewport(760, 360);
      document.documentElement.classList.add("dark");
      await using screen = await render(
        <GTProvider locale={locale} translations={translations}>
          <div className="min-h-dvh bg-background p-6 text-foreground">
            <NtpoBotAlertSettings />
          </div>
        </GTProvider>,
      );
      const title = ko ? "이 기기에서 연구 알림 받기" : "Research alerts on this device";
      const field = screen.getByRole("switch", { name: title });
      await expect.element(field).toHaveAttribute("aria-checked", "true");
      await expect
        .element(
          screen.getByText(
            ko
              ? "승인·질문 알림만 포함해요."
              : "Keeping your selection of approvals and questions.",
          ),
        )
        .toBeVisible();
      await captureBoard("study-alerts-" + locale + "-previous");
      await screen
        .getByRole("button", { name: ko ? "모든 연구 알림 받기" : "Include all study alerts" })
        .click();
      expect(storage.get("ntpo:bot-study-alerts:v1")).toBe("on");
      await captureBoard("study-alerts-" + locale);
      await page.viewport(360, 400);
      document.documentElement.classList.remove("dark");
      await expect.element(field).toHaveAttribute("aria-checked", "true");
      expect(screen.container.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
      await captureBoard("study-alerts-" + locale + "-narrow");
      field.element().focus();
      await userEvent.keyboard(" ");
      await expect.element(field).toHaveAttribute("aria-checked", "false");
      expect(storage.get("ntpo:bot-study-alerts:v1")).toBe("off");
      await screen
        .getByRole("button", { name: ko ? "기존 선택으로 복원" : "Restore previous selection" })
        .click();
      expect(storage.has("ntpo:bot-study-alerts:v1")).toBe(false);
      await expect.element(field).toHaveAttribute("aria-checked", "true");
      expect(storage.get("ntpo:study-approval-notifications:v1")).toBe("on");
      expect(save).not.toHaveBeenCalled();
      expect(requestPermission).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      document.documentElement.classList.toggle("dark", dark);
      initializeI18n(() => {});
    }
  },
);

it("persists and restores all four independent alert combinations after remounting", async () => {
  using _server = serverScope();
  using _locale = researchLocaleScope("en");
  const translations = await getTranslationsSnapshot("en");
  using _notifications = stubGlobal("Notification", { permission: "granted" });
  let generation = 0;
  const view = () => (
    <GTProvider locale="en" translations={translations}>
      <NtpoBotAlertSettings key={generation++} />
    </GTProvider>
  );
  await using screen = await render(view());
  const needs = screen.getByRole("switch", { name: "When you need to act" });
  const results = screen.getByRole("switch", { name: "When results are ready" });
  await expect.element(needs).toHaveAttribute("aria-checked", "true");
  await expect.element(results).toHaveAttribute("aria-checked", "true");
  for (const [field, action, outcome, mode] of [
    [needs, false, true, "off"],
    [results, false, false, "off"],
    [needs, true, false, "needs_you"],
    [results, true, true, "needs_you_and_results"],
  ] as const) {
    await field.click();
    expect(save).toHaveBeenLastCalledWith({
      ntpoBotAlerts: mode,
      ntpoBotResultsOnly: !action && outcome,
    });
    await screen.rerender(view());
    await expect.element(needs).toHaveAttribute("aria-checked", String(action));
    await expect.element(results).toHaveAttribute("aria-checked", String(outcome));
  }
  expect(save).toHaveBeenCalledTimes(4);
});

it("keeps the persisted choice when an older server cannot store results only, a write fails, or permission is missing", async () => {
  using _server = serverScope();
  using _locale = researchLocaleScope("en");
  const translations = await getTranslationsSnapshot("en");
  using _notifications = stubGlobal("Notification", { permission: "granted" });
  server.supports = false;
  const view = () => (
    <GTProvider locale="en" translations={translations}>
      <NtpoBotAlertSettings />
    </GTProvider>
  );
  await using screen = await render(view());
  const needs = screen.getByRole("switch", { name: "When you need to act" });
  const results = screen.getByRole("switch", { name: "When results are ready" });
  await needs.click();
  expect(save).not.toHaveBeenCalled();
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("Could not save results only. Check the ntpo version on this computer.");
  await expect.element(needs).toHaveAttribute("aria-checked", "true");
  await results.click();
  expect(save).toHaveBeenCalledWith({ ntpoBotAlerts: "needs_you" });
  await screen.rerender(view());
  await expect.element(results).toHaveAttribute("aria-checked", "false");
  save.mockResolvedValueOnce(false);
  await needs.click();
  await expect.element(screen.getByRole("alert")).toHaveTextContent("Could not save bot alerts.");
  await expect.element(needs).toHaveAttribute("aria-checked", "true");
  server.writable = false;
  await screen.rerender(view());
  await expect.element(needs).toBeDisabled();
  await expect.element(results).toBeDisabled();
});

it("reports device storage failures without requesting notification access or changing server alerts", async () => {
  using _server = serverScope();
  using _locale = researchLocaleScope("en");
  const translations = await getTranslationsSnapshot("en");
  const requestPermission = vi.fn().mockResolvedValue("denied");
  using _notifications = stubGlobal("Notification", { permission: "default", requestPermission });
  using _storage = stubGlobal("localStorage", {
    getItem: () => null,
    setItem: () => {
      throw new Error("read only");
    },
  });
  await using screen = await render(
    <GTProvider locale="en" translations={translations}>
      <NtpoBotAlertSettings />
    </GTProvider>,
  );
  const device = screen.getByRole("switch", { name: "Research alerts on this device" });
  await device.click();
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("Could not save the setting on this device.");
  await expect.element(device).toHaveAttribute("aria-checked", "false");
  expect(requestPermission).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
  await screen.getByRole("button", { name: "Allow notifications" }).click();
  expect(requestPermission).toHaveBeenCalledTimes(1);
});
