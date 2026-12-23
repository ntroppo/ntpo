import { describe, expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../test/render";
import { expectTextIn } from "./harness.testkit";
import { DEFAULT_CLIENT_SETTINGS } from "@ntpo/contracts";

import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
import { startI18n, whenLocaleReady } from "~/i18n/runtime";

import { researchLocaleScope } from "./harness.testkit";
import { getResearchLocale } from "./i18n";
import { ResearchLanguageToggle } from "./LanguageToggle";
import { RecordKindLabel, ResearchFailureNotice } from "./ui";

describe("research shared views", () => {
  it("toggles the app language from the research view and keeps research copy in step", async () => {
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, language: "ko" });
    startI18n();
    await whenLocaleReady();
    await using screen = await render(
      <>
        <ResearchLanguageToggle />
        <RecordKindLabel kind="decision" />
      </>,
    );
    await expect.element(screen.getByText("확정한 결정")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "English" }));
    await expect.element(screen.getByText("Locked decision")).toBeVisible();
    expect(getResearchLocale()).toBe("en");
    expect(getClientSettings().language).toBe("en");
    await userEvent.click(screen.getByRole("button", { name: "한국어" }));
    await expect.element(screen.getByText("확정한 결정")).toBeVisible();
    expect(getClientSettings().language).toBe("ko");
    await expect
      .element(screen.getByRole("button", { name: "한국어" }))
      .toHaveAttribute("aria-pressed", "true");
  });

  it("explains a research refusal with the server's message and hides interruptions", async () => {
    using _locale = researchLocaleScope("ko");
    await using screen = await render(
      <>
        <ResearchFailureNotice
          failure={{ kind: "research", reason: "too_large", message: "16001 chars" }}
        />
        <ResearchFailureNotice failure={{ kind: "interrupted" }} />
      </>,
    );
    const alert = screen.getByRole("alert");
    await expect.element(alert).toHaveAttribute("data-failure", "too_large");
    await expectTextIn(alert, "내용이 너무 커요");
    await expectTextIn(alert, "서버 메시지: 16001 chars");
    expect(screen.container.querySelectorAll("[role=alert]")).toHaveLength(1);
  });
});
