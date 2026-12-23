import { ProviderDriverKind, ProviderInstanceId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { deriveProviderInstanceEntries } from "../../providerInstances";
import { ProviderModelPicker } from "./ProviderModelPicker";
import { getResearchLocale, setResearchLocale } from "~/research/i18n";
const favorite = vi.hoisted(() => ({
  toggle: vi.fn(async (_provider: ProviderInstanceId, _model: string) => {}),
}));

vi.mock(import("~/hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentModelPreferences: () => ({
    favorites: [{ provider: ProviderInstanceId.make("claude"), model: "claude" }],
    providerModelPreferences: {},
  }),
  useToggleEnvironmentModelFavorite: () => favorite.toggle,
}));
it("opens on the active provider when every favorite belongs to a disabled provider", async () => {
  const entries = deriveProviderInstanceEntries(
    ["Codex", "Claude"].map((name) => ({
      instanceId: ProviderInstanceId.make(name.toLowerCase()),
      driver: ProviderDriverKind.make(name.toLowerCase()),
      enabled: name === "Codex",
      installed: true,
      version: null,
      status: "ready" as const,
      auth: { status: "authenticated" as const },
      checkedAt: "2026-01-01T00:00:00.000Z",
      models: [
        { slug: name.toLowerCase(), name: `${name} model`, isCustom: false, capabilities: {} },
      ],
      slashCommands: [],
      skills: [],
    })),
  );
  const [codex] = entries;

  await using screen = await render(
    <ProviderModelPicker
      environmentId={null}
      activeInstanceId={codex!.instanceId}
      model="codex"
      lockedProvider={null}
      instanceEntries={entries}
      modelOptionsByInstance={new Map(entries.map((entry) => [entry.instanceId, entry.models]))}
      triggerAriaLabel="Choose model"
      onInstanceModelChange={() => {}}
    />,
  );
  await screen.getByRole("button", { name: "Choose model" }).click();
  await expect.element(page.getByRole("option", { name: /Codex model/ })).toBeVisible();
});

it("keeps a starred model's star and reveals the others on hover, keyboard navigation and focus without moving model names", async () => {
  const previousLocale = getResearchLocale();
  setResearchLocale("ko");
  using _locale = { [Symbol.dispose]: () => setResearchLocale(previousLocale) };
  await page.viewport(320, 740);
  const provider = ProviderInstanceId.make("claude");
  const entries = deriveProviderInstanceEntries([
    {
      instanceId: provider,
      driver: ProviderDriverKind.make("claudeAgent"),
      enabled: true,
      installed: true,
      version: null,
      status: "ready" as const,
      auth: { status: "authenticated" as const },
      checkedAt: "2026-01-01T00:00:00.000Z",
      models: [],
      slashCommands: [],
      skills: [],
    },
  ]);
  const select = vi.fn();
  await using screen = await render(
    <ProviderModelPicker
      environmentId={null}
      activeInstanceId={provider}
      model="claude"
      isComposerOwned
      lockedProvider={null}
      instanceEntries={entries}
      modelOptionsByInstance={
        new Map([
          [
            provider,
            [
              { slug: "claude", name: "First model" },
              { slug: "second", name: "Second model" },
            ],
          ],
        ])
      }
      triggerAriaLabel="Choose model"
      onInstanceModelChange={select}
    />,
  );
  await screen.getByRole("button", { name: "Choose model" }).click();
  const search = page.getByPlaceholder("전체 모델 검색");
  await expect.element(search).toBeVisible();
  const favorites = page.getByRole("button", { name: "즐겨찾기", exact: true });
  await expect.element(favorites).toHaveAttribute("aria-pressed", "true");
  const content = document.querySelector("[data-model-picker-content]");
  await vi.waitFor(() => expect(content?.getBoundingClientRect().right).toBeLessThan(320));
  const remove = page.getByRole("button", { name: "즐겨찾기 해제" });
  const opacity = (trigger: typeof remove) =>
    getComputedStyle(trigger.element().querySelector("svg")!).opacity;
  await vi.waitFor(() => expect(opacity(remove)).toBe("1"));
  const name = page
    .getByRole("option", { name: /First model/ })
    .getByText("First model", { exact: true });
  const left = name.element().getBoundingClientRect().left;
  await userEvent.hover(name);
  await vi.waitFor(() => expect(opacity(remove)).toBe("1"));
  expect(name.element().getBoundingClientRect().left).toBe(left);
  await remove.click();
  expect(favorite.toggle).toHaveBeenCalledWith(provider, "claude");
  expect(select).not.toHaveBeenCalled();
  await page.getByRole("button", { name: /Claude/ }).click();
  const add = page.getByRole("button", { name: "즐겨찾기에 추가" });
  await vi.waitFor(() => expect(opacity(add)).toBe("0"));
  await search.click();
  await userEvent.keyboard("{End}");
  await vi.waitFor(() => expect(opacity(add)).toBe("1"));
  await userEvent.keyboard("{Home}");
  await vi.waitFor(() => expect(opacity(add)).toBe("0"));
  await userEvent.keyboard("{Tab}{Tab}");
  await expect.element(add).toHaveFocus();
  await vi.waitFor(() => expect(opacity(add)).toBe("1"));
  await userEvent.keyboard("{Enter}");
  expect(favorite.toggle).toHaveBeenCalledWith(provider, "second");
  expect(select).not.toHaveBeenCalled();
  await search.fill("No such model");
  await expect.element(page.getByText("검색 결과가 없어요.")).toBeVisible();
});
