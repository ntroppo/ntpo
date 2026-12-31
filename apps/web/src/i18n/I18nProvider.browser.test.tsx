import { DEFAULT_CLIENT_SETTINGS } from "@ntpo/contracts";
import { useGT } from "gt-react";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../test/render";
import { __setClientSettingsForTests, persistClientSettingsPatch } from "../hooks/useSettings";
import { getResearchLocale } from "../research/i18n";
import { I18nProvider } from "./I18nProvider";
import { startI18n, whenLocaleReady } from "./runtime";

vi.mock("./translations/zh.json", () => ({
  get default(): unknown {
    throw new Error("catalog chunk unavailable");
  },
}));

function SettingsHeading() {
  const gt = useGT();
  return <h1>{gt("Settings")}</h1>;
}

function BotModelLabel() {
  const gt = useGT();
  return <h1>{gt("Choose a model for ntpo bot")}</h1>;
}

function setup(language: string = DEFAULT_CLIENT_SETTINGS.language) {
  __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, language });
  startI18n();
}

const chooseLanguage = (language: string) =>
  persistClientSettingsPatch({ language }, async () => {});

it("resolves the lowercase bot model label from its translated source key", async () => {
  setup("ko");
  await using screen = await render(
    <I18nProvider>
      <BotModelLabel />
    </I18nProvider>,
  );
  await whenLocaleReady();
  await expect.element(screen.getByRole("heading", { name: "ntpo bot의 모델 선택" })).toBeVisible();
  await chooseLanguage("es");
  await expect
    .element(screen.getByRole("heading", { name: "Elegir un modelo para ntpo bot" }))
    .toBeVisible();
});

it.each([
  ["en-US", "en", "Settings"],
  ["ko-KR", "ko", "설정"],
  ["it-IT", "en", "Settings"],
])("loads the browser catalog by default for %s", async (browserLanguage, locale, heading) => {
  using _languages = vi.spyOn(navigator, "languages", "get").mockReturnValue([browserLanguage]);
  setup();
  await using screen = await render(
    <I18nProvider>
      <SettingsHeading />
    </I18nProvider>,
  );
  await whenLocaleReady();
  await expect.element(screen.getByRole("heading", { name: heading })).toBeVisible();
  expect(document.documentElement.lang).toBe(locale);
  expect(getResearchLocale()).toBe(locale);
});

it("keeps saved Korean when the browser prefers English", async () => {
  using _languages = vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-US"]);
  setup("ko");
  await using screen = await render(
    <I18nProvider>
      <SettingsHeading />
    </I18nProvider>,
  );
  await whenLocaleReady();
  await expect.element(screen.getByRole("heading", { name: "설정" })).toBeVisible();
  expect(document.documentElement.lang).toBe("ko");
});

it("switches the UI to the language chosen in Settings", async () => {
  setup("en");
  await using screen = await render(
    <I18nProvider>
      <SettingsHeading />
    </I18nProvider>,
  );
  await expect.element(screen.getByRole("heading", { name: "Settings" })).toBeVisible();

  await chooseLanguage("es");

  await expect.element(screen.getByRole("heading", { name: "Ajustes" })).toBeVisible();
  expect(document.documentElement.lang).toBe("es");

  await chooseLanguage("en");
  await expect.element(screen.getByRole("heading", { name: "Settings" })).toBeVisible();
  expect(getResearchLocale()).toBe("en");
});

it("stays in English without an error when a language's catalog fails to load", async () => {
  setup("en");
  await using screen = await render(
    <I18nProvider>
      <SettingsHeading />
    </I18nProvider>,
  );

  await chooseLanguage("zh");
  await whenLocaleReady();

  await expect.element(screen.getByRole("heading", { name: "Settings" })).toBeVisible();
});

it("resolves the finished conversations line in Korean and English", async () => {
  function MoreLabel() {
    const gt = useGT();
    return <h2>{gt("Show {count} more finished", { count: 5 })}</h2>;
  }
  setup("ko");
  await using screen = await render(
    <I18nProvider>
      <MoreLabel />
    </I18nProvider>,
  );
  await whenLocaleReady();
  await expect
    .element(screen.getByRole("heading", { name: "완료한 대화 5개 더 보기" }))
    .toBeVisible();
  await chooseLanguage("en");
  await expect.element(screen.getByRole("heading", { name: "Show 5 more finished" })).toBeVisible();
});
