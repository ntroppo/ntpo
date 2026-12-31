import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render, stubGlobal } from "../../../test/render";
import { researchLocaleScope } from "../harness.testkit";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { captureBoard } from "../shell/researchBoard.testkit";
import { ResearchHome } from "./ResearchHome";
import { readyReply } from "./interviewFixture.testkit";

const state = vi.hoisted(() => ({
  projects: ["분류 정확도", "응답 시간"].map((title, i) => ({
    title,
    environmentId: "local",
    id: "p" + i,
  })),
  interviewStep: vi.fn(),
  masterModels: vi.fn(),
  create: vi.fn(async () => ({ draftId: "draft-home", threadId: "home-thread" })),
}));
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useProjects: () => state.projects,
  useQuietThreadShells: () => [],
  useQuietThreadShell: () => null,
  useAllEnvironmentProjectSnapshotsReady: () => true,
  useAllEnvironmentShellsBootstrapped: () => true,
}));
vi.mock("~/state/environments", async (original) => {
  const { provider } = await import("../../modelSelection.testkit");
  const codex = provider({ instanceId: "codex", models: ["gpt-6-astra", "gpt-6-luna"] });
  const catalog = new Map([
    [
      "local",
      [
        {
          ...codex,
          models: codex.models.map((model) => ({
            ...model,
            capabilities: {
              optionDescriptors: [
                {
                  type: "select",
                  id: "reasoningEffort",
                  label: "Reasoning effort",
                  currentValue: "medium",
                  promptInjectedValues: ["ultrathink"],
                  options: [
                    "low",
                    "medium",
                    "high",
                    "xhigh",
                    ...(model.slug === "gpt-6-astra" ? ["max", "ultra", "persistent"] : []),
                    "ultrathink",
                  ].map((id) => ({
                    id,
                    label: id,
                  })),
                },
              ],
            },
          })),
        },
        provider({
          instanceId: "claudeAgent",
          provider: (await import("@ntpo/contracts")).ProviderDriverKind.make("claudeAgent"),
          models: ["Claude Sonnet"],
          supportsTextGeneration: false,
        }),
      ],
    ],
  ]);
  return {
    ...(await original<typeof import("~/state/environments")>()),
    useEnvironmentProviders: () => catalog,
    useEnvironments: () => ({ isReady: true, environments: [{ environmentId: "local" }] }),
    useEnvironmentIdentities: () => [{ environmentId: "local", label: "workstation-7" }],
  };
});
vi.mock("../environmentClient", async () => {
  const { Atom } = await import("effect/reactivity");
  const permissions = Atom.make({});
  const client = {
    studyStateGet: async () => ({ ok: true, value: { study: null } }),
    workspaceStateGet: async () => ({ ok: true, value: { payloadJson: null, updatedAt: null } }),
    studyInterviewStep: state.interviewStep,
    masterModels: state.masterModels,
  };
  return { researchPermissionsAtom: () => permissions, environmentResearchClient: () => client };
});
vi.mock("~/hooks/useScratchProject", () => ({
  useScratchProject: () => ({
    scratchEnvironmentId: () => "local",
    openScratchProject: async () => ({ id: "scratch", environmentId: "local", isScratch: true }),
  }),
}));
vi.mock("~/hooks/useHandleNewThread", async (original) => ({
  ...(await original<typeof import("~/hooks/useHandleNewThread")>()),
  useNewThreadHandler: () => state.create,
}));

it("keeps the home model on the first prompt, study interview and handoff", async () => {
  using _locale = researchLocaleScope("ko");
  using _bridge = stubGlobal("reviewBridge", {
    onClose: () => () => {},
    call: async () => ({ ok: true, revision: 1, data: [] }),
  });
  const previous = { width: window.innerWidth, height: window.innerHeight };
  const registry = AtomRegistry.make();
  const store = useComposerDraftStore.getState();
  const id = DraftId.make("draft-home");
  const dark = document.documentElement.classList.contains("dark");
  try {
    await page.viewport(1200, 820);
    document.documentElement.classList.add("dark");
    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <ResearchHome onDefaultChat={() => {}} />
      </RegistryContext.Provider>,
    );
    await screen.getByRole("button", { name: "연구 설계", exact: true }).click();
    const effort = screen.getByRole("button", { name: /^모델과 추론 강도/ });
    const modelOnly = screen.getByRole("button", { name: /^모델 선택/ });
    const openModels = async () => {
      await effort.click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: /astra|luna/i })
        .click();
    };
    await expect.element(effort).toBeVisible();
    await expect.element(modelOnly).not.toBeInTheDocument();
    await captureBoard("home-model-after");
    await effort.click();
    await page.getByRole("button", { name: "지속형", exact: true }).click();
    await expect.element(page.getByRole("slider")).toHaveAttribute("aria-valuetext", "지속형");
    await captureBoard("home-model-seven");
    await page.viewport(320, 560);
    await expect.element(page.getByRole("slider")).toBeVisible();
    await captureBoard("home-model-seven-narrow");
    await page.viewport(1200, 820);
    await userEvent.keyboard("{Escape}");
    await openModels();
    const luna = page.getByRole("option", { name: /luna/i });
    await expect.element(luna).toBeVisible();
    await captureBoard("home-model-menu");
    await page.getByRole("button", { name: "Claude", exact: true }).click();
    await page.getByRole("option", { name: /Sonnet/ }).click();
    await expect.element(effort).not.toBeInTheDocument();
    await modelOnly.click();
    await page.getByRole("button", { name: "Codex", exact: true }).click();
    await luna.click();
    await effort.click();
    const slider = page.getByRole("slider", { name: "추론 강도" });
    await expect.element(slider).toHaveAttribute("aria-valuetext", "보통");
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(slider).toHaveAttribute("aria-valuetext", "높음");
    await captureBoard("home-model-effort");
    await userEvent.keyboard("{End}");
    await expect.element(slider).toHaveAttribute("aria-valuetext", "매우 높음");
    await userEvent.keyboard("{ArrowLeft}");
    await userEvent.keyboard("{Escape}");
    await expect
      .element(effort)
      .toHaveAttribute("aria-label", "모델과 추론 강도, GPT-6 Luna, 높음");
    expect(state.create).not.toHaveBeenCalled();
    await page.viewport(320, 560);
    await expect.element(effort).toBeVisible();
    await captureBoard("home-model-narrow");
    await effort.click();
    await expect.element(slider).toBeVisible();
    await captureBoard("home-model-effort-narrow");
    await page.getByRole("button", { name: "높음", exact: true }).click();
    await userEvent.keyboard("{Escape}");
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
    await page.viewport(1200, 820);
    const check = async (prompt: unknown) =>
      vi.waitFor(() =>
        expect(store.getComposerDraft(id)).toMatchObject({
          prompt,
          activeProvider: "codex",
          modelSelectionByProvider: {
            codex: { model: "gpt-6-luna", options: [{ id: "reasoningEffort", value: "high" }] },
          },
          modelSelectionExplicit: true,
        }),
      );
    await screen.getByRole("textbox").fill("회의를 정리해 줘");
    await screen.getByRole("button", { name: "보내기" }).click();
    await check("회의를 정리해 줘");
    store.clearComposerContent(id);
    state.masterModels.mockResolvedValueOnce({
      ok: true,
      value: [{ instanceId: "codex", model: "gpt-6-astra", label: "Codex", destination: "codex" }],
    });
    state.masterModels.mockResolvedValue({
      ok: true,
      value: ["gpt-6-astra", "gpt-6-luna"].map((model) => ({
        instanceId: "codex",
        model,
        label: "Codex",
        destination: "codex",
      })),
    });
    state.interviewStep.mockResolvedValue({ ok: true, value: readyReply });
    await screen.getByRole("textbox").fill("응답 속도가 달라지는 이유");
    await screen.getByRole("button", { name: "인터뷰 시작" }).click();
    await expect.element(screen.getByText(/선택한 모델로 인터뷰를 시작할 수 없어요/)).toBeVisible();
    expect(state.interviewStep).not.toHaveBeenCalled();
    await screen.getByRole("button", { name: "다시 시도" }).click();
    await screen.getByRole("button", { name: "이 내용으로 연구 시작" }).click();
    expect(state.interviewStep).toHaveBeenCalledWith(
      expect.objectContaining({
        effort: "high",
        route: expect.objectContaining({ model: "gpt-6-luna" }),
      }),
    );
    await check(expect.stringContaining(readyReply.handoffPrompt + "\n\n"));
    expect(store.getComposerDraft(id)?.prompt).toContain("연구 설계 초안");
  } finally {
    document.documentElement.classList.toggle("dark", dark);
    store.clearComposerContent(id);
    registry.dispose();
    await page.viewport(previous.width, previous.height);
  }
});
