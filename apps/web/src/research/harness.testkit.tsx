import type { ReactNode } from "react";
import { expect, vi } from "vite-plus/test";
import type { Locator } from "vite-plus/test/browser";

import type { ResearchPermissions } from "./client";
import { ResearchProvider } from "./context";
import { getResearchLocale, type ResearchLocale, setResearchLocale } from "./i18n";
import { ALL_ALLOWED, type createFakeResearch } from "./fixtures.testkit";

export function ResearchHarness(props: {
  readonly fake: ReturnType<typeof createFakeResearch>;
  readonly permissions?: ResearchPermissions;
  readonly children: ReactNode;
}) {
  return (
    <ResearchProvider calls={props.fake.calls} permissions={props.permissions ?? ALL_ALLOWED}>
      <div className="w-[56rem] bg-background p-4 text-foreground">{props.children}</div>
    </ResearchProvider>
  );
}

export async function expectTextIn(locator: Locator, part: string) {
  await vi.waitFor(() => expect(locator.element().textContent ?? "").toContain(part));
}

export function researchLocaleScope(locale: ResearchLocale): Disposable {
  const previous = getResearchLocale();
  setResearchLocale(locale);
  return {
    [Symbol.dispose]: () => setResearchLocale(previous),
  };
}
