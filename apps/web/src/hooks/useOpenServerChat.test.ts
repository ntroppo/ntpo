import {
  ANTIGRAVITY_DEFAULT_MODEL,
  EnvironmentId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  resolvePreferredProjectForServer,
  resolveServerChatModelSelection,
} from "./useOpenServerChat";

function providerFixture(overrides: Partial<ServerProvider>): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make("claude-work"),
    driver: ProviderDriverKind.make("claudeAgent"),
    enabled: true,
    installed: true,
    version: "1.0.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-01-01T00:00:00.000Z",
    models: [{ slug: "claude-sonnet-4-6", name: "Claude Sonnet 4.6" }],
    slashCommands: [],
    skills: [],
    ...overrides,
  } as unknown as ServerProvider;
}

describe("resolveServerChatModelSelection", () => {
  it("prefers an enabled ready provider instance and its first model", () => {
    const selection = resolveServerChatModelSelection(
      [
        providerFixture({
          instanceId: ProviderInstanceId.make("claude-disabled"),
          enabled: false,
          status: "disabled",
        }),
        providerFixture({
          instanceId: ProviderInstanceId.make("claude-live"),
          enabled: true,
          status: "ready",
          models: [
            {
              slug: "claude-opus-4-6",
              name: "Claude Opus 4.6",
              isCustom: false,
              capabilities: null,
            },
          ],
        }),
      ],
      "claudeAgent",
    );
    expect(selection).toEqual({
      instanceId: ProviderInstanceId.make("claude-live"),
      model: "claude-opus-4-6",
    });
  });

  it("starts with the provider's default model even when a newer one is listed first", () => {
    const model = { isCustom: false, capabilities: null };
    const selection = resolveServerChatModelSelection(
      [
        providerFixture({
          models: [
            { ...model, slug: "claude-opus-9-1", name: "Claude Opus 9.1" },
            { ...model, slug: "claude-opus-5-6", name: "Claude Opus 5.6", isDefault: true },
          ],
        }),
      ],
      "claudeAgent",
    );
    expect(selection.model).toBe("claude-opus-5-6");
  });

  it("uses the ready Antigravity instance and its advertised model on the target server", () => {
    const driver = ProviderDriverKind.make("antigravity");
    const selection = resolveServerChatModelSelection(
      [
        providerFixture({}),
        providerFixture({ driver, status: "error" }),
        providerFixture({
          driver,
          instanceId: ProviderInstanceId.make("antigravity-work"),
          models: [{ slug: "gemini-pro", name: "Gemini Pro", isCustom: false, capabilities: null }],
        }),
      ],
      "antigravity",
    );
    expect(selection).toEqual({
      instanceId: ProviderInstanceId.make("antigravity-work"),
      model: "gemini-pro",
    });
  });

  it("starts any connected agent, and prefers its working account over a failing one", () => {
    const driver = ProviderDriverKind.make("cursor");
    const failing = providerFixture({
      driver,
      instanceId: ProviderInstanceId.make("cursor"),
      status: "error",
    });
    const working = providerFixture({
      driver,
      instanceId: ProviderInstanceId.make("cursor-work"),
      status: "warning",
      models: [{ slug: "auto", name: "Auto", isCustom: false, capabilities: null }],
    });
    expect(resolveServerChatModelSelection([failing, working], driver)).toEqual({
      instanceId: ProviderInstanceId.make("cursor-work"),
      model: "auto",
    });
  });

  it("uses Antigravity defaults when the server only reports another driver", () => {
    expect(resolveServerChatModelSelection([providerFixture({})], "antigravity")).toEqual({
      instanceId: ProviderInstanceId.make("antigravity"),
      model: ANTIGRAVITY_DEFAULT_MODEL,
    });
  });

  it("falls back to canonical defaults when the server reports no matching provider", () => {
    const codex = resolveServerChatModelSelection([], "codex");
    expect(codex.instanceId).toBe(ProviderInstanceId.make("codex"));
    expect(codex.model.length).toBeGreaterThan(0);

    const claude = resolveServerChatModelSelection(null, "claudeAgent");
    expect(claude.instanceId).toBe(ProviderInstanceId.make("claude"));
    expect(claude.model.length).toBeGreaterThan(0);
  });
});

describe("resolvePreferredProjectForServer", () => {
  const gpu = EnvironmentId.make("gpu-01");
  const desk = EnvironmentId.make("desk");

  it("picks the most recently updated non-scratch, non-archived project for the server", () => {
    const picked = resolvePreferredProjectForServer(
      [
        { environmentId: desk, id: ProjectId.make("p-desk"), updatedAt: "2026-12-01T00:00:00Z" },
        {
          environmentId: gpu,
          id: ProjectId.make("p-scratch"),
          isScratch: true,
          updatedAt: "2026-12-10T00:00:00Z",
        },
        {
          environmentId: gpu,
          id: ProjectId.make("p-archived"),
          archivedAt: "2026-12-09T00:00:00Z",
          updatedAt: "2026-12-11T00:00:00Z",
        },
        { environmentId: gpu, id: ProjectId.make("p-old"), updatedAt: "2026-11-01T00:00:00Z" },
        { environmentId: gpu, id: ProjectId.make("p-new"), updatedAt: "2026-12-05T00:00:00Z" },
      ],
      gpu,
    );
    expect(picked).toEqual({ environmentId: gpu, projectId: ProjectId.make("p-new") });
  });

  it("returns null when the server has only scratch or archived projects", () => {
    const picked = resolvePreferredProjectForServer(
      [
        { environmentId: gpu, id: ProjectId.make("p-scratch"), isScratch: true },
        {
          environmentId: gpu,
          id: ProjectId.make("p-archived"),
          archivedAt: "2026-12-01T00:00:00Z",
        },
      ],
      gpu,
    );
    expect(picked).toBeNull();
  });
});
