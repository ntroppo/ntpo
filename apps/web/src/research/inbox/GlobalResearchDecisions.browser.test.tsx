import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentProject } from "@ntpo/client-runtime/state/models";
import { EnvironmentId, ProjectId, TrimmedNonEmptyString } from "@ntpo/contracts";
import { AtomRegistry } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import type { ResearchClient } from "../client";
import {
  ALL_ALLOWED,
  cardFixture,
  compassFixture,
  createFakeResearch,
  decisionFixture,
  ok,
  T0,
} from "../fixtures.testkit";
import { researchLocaleScope } from "../harness.testkit";

const state = vi.hoisted<{
  projects: EnvironmentProject[];
  clients: Map<EnvironmentId, ResearchClient>;
}>(() => ({
  projects: [],
  clients: new Map(),
}));

vi.mock("../../state/entities", () => ({
  useProjects: () => state.projects,
}));

vi.mock("../environmentClient", async () => {
  const { Atom } = await import("effect/reactivity");
  const permissions = Atom.make(ALL_ALLOWED);
  return {
    environmentResearchClient: (_registry: unknown, environmentId: EnvironmentId) =>
      state.clients.get(environmentId)!,
    researchPermissionsAtom: () => permissions,
  };
});

import { GlobalResearchDecisions } from "./GlobalResearchDecisions";

const ENV_LOCAL = EnvironmentId.make("local");
const PROJECT_A = ProjectId.make("project-alpha");
const PROJECT_B = ProjectId.make("project-beta");

function projectStub(id: ProjectId, title: string): EnvironmentProject {
  return {
    id,
    environmentId: ENV_LOCAL,
    title: TrimmedNonEmptyString.make(title),
    workspaceRoot: TrimmedNonEmptyString.make(`/workspace/${id}`),
    defaultModelSelection: null,
    scripts: [],
    createdAt: T0,
    updatedAt: T0,
  };
}

function mountScope(projects: EnvironmentProject[], calls: ResearchClient) {
  state.projects = projects;
  state.clients.set(ENV_LOCAL, calls);
  return {
    [Symbol.dispose]: () => {
      state.projects = [];
      state.clients.clear();
    },
  };
}

describe("GlobalResearchDecisions", () => {
  it("renders nothing when no projects have active decision cards", async () => {
    using _locale = researchLocaleScope("ko");
    const fake = createFakeResearch({
      compassGet: () => ok(compassFixture({ projectId: PROJECT_A })),
      inboxList: () => ok({ cards: [] }),
    });
    using _scope = mountScope([projectStub(PROJECT_A, "Alpha 연구")], fake.calls);
    const registry = AtomRegistry.make();
    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <GlobalResearchDecisions />
      </RegistryContext.Provider>,
    );
    await expect.poll(() => fake.inputsOf("inboxList").length).toBe(1);
    expect(screen.container.querySelector('[data-testid="global-research-decisions"]')).toBeNull();
  });

  it("surfaces active decision cards across projects and locks selected choice", async () => {
    using _locale = researchLocaleScope("ko");
    let locked = false;
    const cardAlpha = cardFixture({
      id: "rcard_alpha",
      projectId: PROJECT_A,
      question: "평가 지표 기본값을 무엇으로 고정할까요?",
    });
    const fake = createFakeResearch({
      compassGet: ({ projectId }) => ok(compassFixture({ projectId })),
      inboxList: ({ projectId }) =>
        ok({
          cards: projectId === PROJECT_A && !locked ? [cardAlpha] : [],
        }),
      cardSelect: () => {
        locked = true;
        return ok({
          card: cardFixture({
            id: "rcard_alpha",
            projectId: PROJECT_A,
            question: "평가 지표 기본값을 무엇으로 고정할까요?",
            status: "locked",
            inbox: "read",
            lockedDecisionId: "rd_metric",
          }),
          decision: decisionFixture({
            id: "rd_metric",
            projectId: PROJECT_A,
            choice: {
              optionId: "o2",
              label: "T=4·6만 10시드로 축소 실행",
              rationale: "",
              proposedBy: "agent",
            },
          }),
        });
      },
    });
    using _scope = mountScope(
      [projectStub(PROJECT_A, "Alpha 연구"), projectStub(PROJECT_B, "Beta 연구")],
      fake.calls,
    );
    const registry = AtomRegistry.make();
    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <GlobalResearchDecisions />
      </RegistryContext.Provider>,
    );
    await expect.element(screen.getByRole("heading", { name: "Alpha 연구" })).toBeVisible();
    await expect.element(screen.getByText("평가 지표 기본값을 무엇으로 고정할까요?")).toBeVisible();
    expect(screen.container.querySelector(`[data-project-decisions="${PROJECT_B}"]`)).toBeNull();

    await userEvent.click(screen.getByRole("radio", { name: /T=4·6만 10시드로 축소 실행/u }));
    await userEvent.click(screen.getByTestId("confirm-choice"));
    await vi.waitFor(() =>
      expect(fake.inputsOf("cardSelect")).toEqual([{ cardId: "rcard_alpha", optionId: "o2" }]),
    );
  });
});
