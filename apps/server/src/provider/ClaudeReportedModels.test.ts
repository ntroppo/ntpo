import { assert, expect, it } from "vite-plus/test";
import { BUNDLED_CLAUDE_MODEL_CATALOG, type ClaudeModelCatalog } from "./ClaudeModelCatalog.ts";
import { claudeReportedModels, withClaudeReportedModels } from "./ClaudeReportedModels.ts";

const syntheticCatalog: ClaudeModelCatalog = {
  models: [
    {
      model: {
        slug: "claude-synthetic-next",
        name: "Synthetic Next",
        aliases: ["synthetic"],
        isCustom: false,
        capabilities: null,
      },
      runtime: {},
      compatibility: {},
    },
  ],
};

it("merges discovered models without duplicating aliases or custom models", () => {
  const { models, hasNonCatalogModels } = claudeReportedModels(
    BUNDLED_CLAUDE_MODEL_CATALOG,
    [{ slug: "gateway/custom[1m]", name: "Mine" }],
    [
      { value: "default", displayName: "Default", description: "" },
      { value: "sonnet", displayName: "Sonnet", description: "" },
      { value: "gateway/custom", displayName: "Custom", description: "" },
      {
        value: "gateway/new[1m]",
        displayName: "New",
        description: "",
        supportsEffort: true,
        supportedEffortLevels: ["low", "high"],
      },
      { value: "gateway/new", displayName: "Duplicate", description: "" },
    ],
  );
  expect(hasNonCatalogModels).toBe(true);
  expect(models.map((model) => model.slug)).toEqual(["gateway/new[1m]"]);
  expect(models[0]?.capabilities?.optionDescriptors).toEqual([
    {
      id: "effort",
      label: "Reasoning",
      type: "select",
      options: [
        { id: "default", label: "Default", isDefault: true },
        { id: "low", label: "Low" },
        { id: "high", label: "High" },
      ],
    },
  ]);
});

it("counts a configured gateway alias as reported even when it resolves to a catalog model", () => {
  const reported = [
    {
      value: "gateway/current[1m]",
      resolvedModel: "claude-synthetic-next",
      displayName: "Current",
      description: "",
    },
  ];

  assert.deepStrictEqual(claudeReportedModels(syntheticCatalog, ["GATEWAY/current"], reported), {
    models: [],
    hasNonCatalogModels: true,
  });
  assert.deepStrictEqual(claudeReportedModels(syntheticCatalog, [], reported), {
    models: [],
    hasNonCatalogModels: false,
  });
});

it.each([
  ["synthetic", "gateway/current", ["synthetic"], true],
  ["synthetic", "gateway/current", ["gateway/current"], true],
  ["synthetic", "gateway/current", [], false],
  ["synthetic", "", ["synthetic"], false],
  ["synthetic", "SYNTHETIC[1m]", ["synthetic"], false],
  ["synthetic", "claude-synthetic-next", ["synthetic"], false],
  ["synthetic", "global.anthropic.claude-synthetic-next-v1:0[1m]", ["synthetic"], false],
  ["sonnet", "gateway/current", ["sonnet"], false],
  ["sonnet", "gateway/current", ["gateway/current"], false],
  ["sonnet", "global.anthropic.claude-sonnet-5-5[1m]", ["sonnet"], false],
])(
  "checks gateway inventory for %s resolving to %s with custom models %j",
  (value, resolvedModel, customModels, hasNonCatalogModels) => {
    const catalog = value === "sonnet" ? BUNDLED_CLAUDE_MODEL_CATALOG : syntheticCatalog;
    const reported = [{ value, resolvedModel, displayName: "", description: "" }];

    assert.deepStrictEqual(claudeReportedModels(catalog, customModels, reported), {
      models: [],
      hasNonCatalogModels,
    });
  },
);

const reportedRow = (value: string, resolvedModel: string, displayName: string) => ({
  value,
  resolvedModel,
  displayName,
  description: "",
  supportsEffort: true,
  supportedEffortLevels: ["low" as const, "medium" as const],
});

it("lists a release the catalog does not know yet when a family alias moves to it", () => {
  const { models, hasNonCatalogModels } = claudeReportedModels(
    BUNDLED_CLAUDE_MODEL_CATALOG,
    [],
    [
      reportedRow("default", "claude-opus-9-1", "Default (recommended)"),
      reportedRow("opus", "claude-opus-9-1", "Opus 9.1"),
      reportedRow("claude-opus-9-1", "claude-opus-9-1", "Opus 9.1"),
      reportedRow("claude-opus-9", "claude-opus-9", "Opus 9"),
      reportedRow("sonnet", "claude-sonnet-5-6", "Sonnet 5.6"),
      reportedRow("haiku", "claude-haiku-5-5-20261007", "Haiku 5.5"),
    ],
  );

  expect(models.map(({ slug, name }) => [slug, name])).toEqual([
    ["claude-opus-9-1", "Claude Opus 9.1"],
    ["claude-opus-9", "Claude Opus 9"],
  ]);
  expect(hasNonCatalogModels).toBe(true);
  const listed = withClaudeReportedModels(
    BUNDLED_CLAUDE_MODEL_CATALOG.models.map(({ model }) => model),
    models,
  );
  expect(listed.slice(0, 3).map(({ slug }) => slug)).toEqual([
    "claude-opus-9-1",
    "claude-opus-9",
    "claude-opus-5-6",
  ]);
  expect(listed.filter(({ isDefault }) => isDefault).map(({ slug }) => slug)).toEqual([
    "claude-opus-5-6",
  ]);
});

it("lists a new release that only the default row points at", () => {
  const rows = (resolvedModel: string) => [
    reportedRow("default", resolvedModel, "Default (recommended)"),
    reportedRow("sonnet", "claude-sonnet-5-6", "Sonnet 5.6"),
  ];
  const report = (resolvedModel: string) => {
    const { models, hasNonCatalogModels } = claudeReportedModels(
      BUNDLED_CLAUDE_MODEL_CATALOG,
      [],
      rows(resolvedModel),
    );
    return { slugs: models.map(({ slug }) => slug), hasNonCatalogModels };
  };
  expect(report("claude-opus-9-1")).toEqual({
    slugs: ["claude-opus-9-1"],
    hasNonCatalogModels: false,
  });
  expect(report("claude-opus-5-6").slugs).toEqual([]);
  expect(report("gateway/current").slugs).toEqual([]);
});

it("keeps the id a cloud backend needs for a new release", () => {
  const reported = [reportedRow("opus", "us.anthropic.claude-opus-9-1-v1:0", "Opus")];
  const { models } = claudeReportedModels(BUNDLED_CLAUDE_MODEL_CATALOG, [], reported);
  expect(models.map(({ slug, name }) => [slug, name])).toEqual([
    ["us.anthropic.claude-opus-9-1-v1:0", "Claude Opus 9.1"],
  ]);
  expect(claudeReportedModels(BUNDLED_CLAUDE_MODEL_CATALOG, ["opus"], reported).models).toEqual([]);
});
