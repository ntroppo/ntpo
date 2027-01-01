import type {
  GlobalSkillOrigin,
  ServerProviderSkill,
  SkillSourceContents,
  SkillSourceEntry,
} from "@ntpo/contracts";
import { DEFAULT_SERVER_SETTINGS, GlobalSkillsRpcError } from "@ntpo/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import "../../index.css";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  skills: [] as unknown[],
  ownSkills: [] as unknown[],
  codexSkills: [] as unknown[],
  origins: [] as unknown[],
  updates: [] as unknown[],
  installable: true,
  projectScope: false,
  inspect: vi.fn(),
  install: vi.fn(),
  remove: vi.fn(),
  updateSettings: vi.fn(),
}));

vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: unknown) =>
    typeof command === "function" ? command : vi.fn()) as never,
}));
vi.mock(import("../../state/globalSkills"), async () => {
  const { Atom, AsyncResult } = await import("effect/reactivity");
  const allowed = { permissionAtom: () => Atom.make(true) };
  return {
    globalSkillsEnvironment: {
      inspect: Object.assign(state.inspect, allowed),
      install: Object.assign(state.install, allowed),
      remove: Object.assign(state.remove, allowed),
      origins: () => Atom.make(() => AsyncResult.success(state.origins)),
      updates: () => Atom.make(() => AsyncResult.success(state.updates)),
    },
  } as never;
});
vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      updateSettings: Object.assign(state.updateSettings, {
        permissionAtom: () => Atom.make(true),
      }),
      configValueAtom: () =>
        Atom.make(() => ({
          environment: {
            platform: { os: "linux" },
            capabilities: { skillInstall: state.installable },
          },
          providers: [
            { driver: "codex", enabled: true, skills: [...state.skills, ...state.codexSkills] },
            { driver: "claudeAgent", enabled: true, skills: [...state.skills, ...state.ownSkills] },
          ],
        })),
    } as unknown as typeof actual.serverEnvironment,
  };
});
vi.mock(import("../../hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentSettings: ((_id: unknown, select: (settings: unknown) => unknown) =>
    select(DEFAULT_SERVER_SETTINGS)) as never,
}));
vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  usePrimaryEnvironmentId: () => null,
}));
vi.mock(import("./BuiltInSkillSettings"), () => ({
  BuiltInSkillSetting: () => <></>,
  useBuiltInSkills: () => [],
}));
vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => ({
    scope: { kind: state.projectScope ? "project" : "environment" },
    environment: {
      environmentId: "env",
      label: "Lab server",
      connection: { phase: "connected" },
      serverConfig: {},
    },
  })) as never,
}));

import { SkillsSettingsPanel } from "./SkillsSettingsPanel";

const published = (name: string): ServerProviderSkill => ({
  name: `ntpo:${name}`,
  displayName: name,
  description: `${name} description`,
  path: `/home/me/.ntpo/skills/${name}/SKILL.md`,
  scope: "ntpo",
  enabled: true,
});
const github = (name: string, update: GlobalSkillOrigin["update"] = "none"): GlobalSkillOrigin => ({
  name: `ntpo:${name}`,
  kind: "github",
  location: "acme/skills",
  source: `https://github.com/acme/skills/tree/HEAD/${name}`,
  update,
});
const entry = (name: string, over: Partial<SkillSourceEntry> = {}): SkillSourceEntry => ({
  path: `skills/${name}`,
  name: `ntpo:${name}`,
  displayName: name,
  description: `${name} description`,
  status: "new",
  counts: { document: 1, executable: 2, other: 0 },
  files: [
    { path: "run.sh", kind: "executable" },
    { path: "SKILL.md", kind: "document" },
  ],
  url: `https://github.com/acme/skills/tree/abc123/skills/${name}`,
  ...over,
});
const contents = (...skills: SkillSourceEntry[]): SkillSourceContents => ({
  source: "https://github.com/acme/skills",
  kind: "github",
  revision: "abc123",
  skills,
  truncated: false,
});

function setup(over: Partial<typeof state> = {}) {
  Object.assign(state, {
    skills: [],
    ownSkills: [],
    codexSkills: [],
    origins: [],
    updates: [],
    installable: true,
    projectScope: false,
    ...over,
  });
  const done = AsyncResult.success({ globalSkillsDir: "/home/me/.ntpo/skills", skills: [] });
  state.inspect.mockReset();
  state.install.mockReset().mockResolvedValue(done);
  state.remove.mockReset().mockResolvedValue(done);
  state.updateSettings.mockReset().mockResolvedValue(AsyncResult.success(undefined));
}

it("installs exactly the version whose contents were shown", async () => {
  setup();
  state.inspect.mockResolvedValue(AsyncResult.success(contents(entry("pdf"))));
  await using screen = await render(<SkillsSettingsPanel />);
  await userEvent.click(screen.getByRole("button", { name: "Add skill" }));
  await userEvent.type(
    screen.getByRole("textbox", { name: /GitHub address/ }),
    "github.com/acme/skills{Enter}",
  );
  await expect.element(screen.getByText("1 document, 2 programs")).toBeVisible();
  expect(state.install).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Show files" }));
  await expect.element(screen.getByText("run.sh")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "Read them on GitHub" }))
    .toHaveAttribute("href", "https://github.com/acme/skills/tree/abc123/skills/pdf");

  await userEvent.click(screen.getByRole("button", { name: "Install", exact: true }));
  expect(state.install).toHaveBeenCalledExactlyOnceWith({
    environmentId: "env",
    input: {
      source: "https://github.com/acme/skills",
      revision: "abc123",
      paths: ["skills/pdf"],
    },
  });
  await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
});

it("installs only the chosen skills and refuses ones that clash with another skill", async () => {
  setup();
  state.inspect.mockResolvedValue(
    AsyncResult.success(contents(entry("pdf"), entry("docx"), entry("taken", { status: "taken" }))),
  );
  await using screen = await render(<SkillsSettingsPanel />);
  await userEvent.click(screen.getByRole("button", { name: "Add skill" }));
  await userEvent.type(
    screen.getByRole("textbox", { name: /GitHub address/ }),
    "acme/skills{Enter}",
  );
  await expect.element(screen.getByRole("checkbox", { name: "taken" })).toBeDisabled();
  await expect.element(screen.getByRole("button", { name: "Install", exact: true })).toBeDisabled();
  await userEvent.click(screen.getByRole("checkbox", { name: "docx" }));
  await userEvent.click(screen.getByRole("button", { name: "Install 1", exact: true }));
  expect(state.install.mock.calls[0]?.[0].input.paths).toEqual(["skills/docx"]);
});

it("keeps the typed address and says why when nothing is there", async () => {
  setup();
  state.inspect.mockResolvedValue(
    AsyncResult.failure(
      Cause.fail(new GlobalSkillsRpcError({ message: "missing", reason: "not-found" })),
    ),
  );
  await using screen = await render(<SkillsSettingsPanel />);
  await userEvent.click(screen.getByRole("button", { name: "Add skill" }));
  const address = screen.getByRole("textbox", { name: /GitHub address/ });
  await userEvent.type(address, "acme/typo{Enter}");
  await expect.element(screen.getByText(/Nothing was found there/)).toBeVisible();
  await expect.element(address).toHaveValue("acme/typo");
});

it("offers an update only where one exists and shows it before replacing files", async () => {
  setup({
    skills: [published("pdf"), published("docx")],
    origins: [github("pdf"), github("docx")],
    updates: [github("pdf", "available"), github("docx")],
  });
  state.inspect.mockResolvedValue(
    AsyncResult.success(contents(entry("pdf", { status: "update" }), entry("other"))),
  );
  await using screen = await render(<SkillsSettingsPanel />);
  const update = screen.getByRole("button", { name: "Update", exact: true });
  await expect.element(update).toBeVisible();
  expect(update.elements()).toHaveLength(1);
  await userEvent.click(update);
  expect(state.inspect.mock.calls[0]?.[0].input).toEqual({ source: github("pdf").source });
  const dialog = screen.getByRole("dialog");
  await expect.element(dialog.getByText(/Changes you made to this skill/)).toBeVisible();
  expect(dialog.getByText("other description").query()).toBeNull();
  expect(state.install).not.toHaveBeenCalled();
  await userEvent.click(dialog.getByRole("button", { name: "Update", exact: true }));
  expect(state.install.mock.calls[0]?.[0].input.paths).toEqual(["skills/pdf"]);
});

it("deletes a skill only after the person confirms", async () => {
  setup({ skills: [published("pdf")], origins: [github("pdf")] });
  await using screen = await render(<SkillsSettingsPanel />);
  await userEvent.click(screen.getByRole("button", { name: "Delete pdf" }));
  expect(state.remove).not.toHaveBeenCalled();
  await userEvent.click(
    screen.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }),
  );
  expect(state.remove).toHaveBeenCalledExactlyOnceWith({
    environmentId: "env",
    input: { name: "ntpo:pdf" },
  });
});

it("lists an agent's own skills without controls and hides installing on older servers", async () => {
  setup({
    installable: false,
    ownSkills: [
      {
        name: "paper-review",
        description: "Reviews papers",
        path: "/home/me/.claude/skills/paper-review/SKILL.md",
        scope: "user",
        enabled: true,
      },
    ],
  });
  await using screen = await render(<SkillsSettingsPanel />);
  await expect.element(screen.getByText("paper-review")).toBeVisible();
  await expect.element(screen.getByText("Claude", { exact: true })).toBeVisible();
  await expect.element(screen.getByText(/Update ntpo on Lab server/)).toBeVisible();
  expect(screen.getByRole("button").elements()).toEqual([]);
  expect(screen.getByRole("switch").elements()).toEqual([]);
});

const own = (home: string, name: string, description: string) => ({
  name,
  description,
  path: `/home/me/${home}/skills/${name}/SKILL.md`,
  scope: "user",
  enabled: true,
});

it("shows copies of one skill as one row that names each agent", async () => {
  setup({
    codexSkills: [
      own(".codex", "ingest", "Reads history"),
      own(".agents", "ingest", "Reads history"),
      own(".codex", "review", "Reviews code"),
    ],
    ownSkills: [
      own(".claude", "ingest", "Reads history"),
      own(".claude", "review", "Reviews papers"),
    ],
  });
  await using screen = await render(<SkillsSettingsPanel />);
  await expect.element(screen.getByText("Reads history")).toBeVisible();
  expect(screen.getByText("Reads history").elements()).toHaveLength(1);
  expect(screen.getByText("review", { exact: true }).elements()).toHaveLength(2);
  expect(screen.getByText("Codex", { exact: true }).elements()).toHaveLength(2);
  expect(screen.getByText("Claude", { exact: true }).elements()).toHaveLength(2);
});

it("searches both lists by name and description", async () => {
  setup({
    skills: [published("pdf")],
    ownSkills: [
      own(".claude", "paper-review", "Reviews papers"),
      own(".claude", "ingest", "Reads history"),
    ],
  });
  await using screen = await render(<SkillsSettingsPanel />);
  const search = screen.getByRole("searchbox", { name: "Search skills" });
  await userEvent.type(search, "REVIEWS pap");
  await expect.element(screen.getByText("ingest")).not.toBeInTheDocument();
  await expect.element(screen.getByText("paper-review")).toBeVisible();
  expect(screen.getByText("pdf", { exact: true }).query()).toBeNull();
  expect(screen.getByRole("button", { name: "Add skill" }).query()).toBeNull();

  await userEvent.fill(search, "pdf");
  await expect.element(screen.getByText("pdf", { exact: true })).toBeVisible();
  expect(screen.getByText("paper-review").query()).toBeNull();

  await userEvent.type(search, "{Escape}");
  await expect.element(screen.getByText("paper-review")).toBeVisible();
});
