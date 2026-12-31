import type { ModelInfo as ClaudeModelInfo } from "@anthropic-ai/claude-agent-sdk";
import type { CustomModelSetting, ServerProviderModel } from "@ntpo/contracts";
import { readCustomModelEntries } from "@ntpo/shared/model";
import {
  CLAUDE_CODE_FAMILY_ALIASES,
  type ClaudeModelCatalog,
  stripClaudeBackendDecoration,
} from "./ClaudeModelCatalog.ts";

const CLAUDE_EFFORT_LABELS: Readonly<Record<string, string>> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra High",
  max: "Max",
};

function stripClaudeContextWindowSuffix(value: string): string {
  return value.replace(/\[[^\]]*\]$/, "").trim();
}

const FIRST_PARTY_MODEL = /^claude-(opus|sonnet|haiku|fable)-(\d{1,2})(?:-(\d{1,2}))?$/;

function firstPartyModel(id: string) {
  const bare = stripClaudeBackendDecoration(stripClaudeContextWindowSuffix(id).toLowerCase());
  const [slug, family, major, minor] = FIRST_PARTY_MODEL.exec(bare.replace(/-\d{8}$/, "")) ?? [];
  if (!slug || !family || !major) return undefined;
  const version = minor ? `${major}.${minor}` : major;
  return {
    slug,
    family,
    rank: Number(major) * 100 + Number(minor ?? 0),
    name: `Claude ${family.charAt(0).toUpperCase()}${family.slice(1)} ${version}`,
  };
}

/** Lists each model Claude Code reported ahead of the older models of its family. */
export function withClaudeReportedModels(
  listed: ReadonlyArray<ServerProviderModel>,
  reported: ReadonlyArray<ServerProviderModel>,
): ReadonlyArray<ServerProviderModel> {
  const models = [...listed];
  for (const model of reported) {
    const added = firstPartyModel(model.slug);
    const index = models.findIndex((candidate) => {
      const other = firstPartyModel(candidate.slug);
      return added && other?.family === added.family && other.rank < added.rank;
    });
    models.splice(index < 0 ? models.length : index, 0, model);
  }
  return models;
}

export function claudeReportedModels(
  catalog: ClaudeModelCatalog,
  customModels: ReadonlyArray<CustomModelSetting>,
  reported: ReadonlyArray<ClaudeModelInfo> | undefined,
): { models: ReadonlyArray<ServerProviderModel>; hasNonCatalogModels: boolean } {
  if (!reported?.length) return { models: [], hasNonCatalogModels: false };
  const catalogIds = new Set(
    catalog.models
      .flatMap(({ model }) => [model.slug, ...(model.aliases ?? [])])
      .map((id) => stripClaudeContextWindowSuffix(id).toLowerCase()),
  );
  const customIds = new Set(
    readCustomModelEntries(customModels).map((entry) =>
      stripClaudeContextWindowSuffix(entry.slug).toLowerCase(),
    ),
  );
  const known = new Set([...catalogIds, ...customIds]);
  let hasNonCatalogModels = false;
  const models: Array<ServerProviderModel> = [];
  for (const info of reported) {
    const slug = info.value.trim();
    // `default` and family aliases move to each new release, so the model behind them tells
    // whether it is new. `default` itself is not a model.
    const isDefaultRow = slug === "default";
    const firstParty = firstPartyModel(info.resolvedModel?.trim() || slug);
    if (!slug || (isDefaultRow && !firstParty)) continue;
    const valueId = stripClaudeContextWindowSuffix(slug).toLowerCase();
    const resolvedId = stripClaudeContextWindowSuffix(info.resolvedModel ?? "").toLowerCase();
    const ids = [valueId, resolvedId].filter((id) => id.length > 0);
    const gatewayValue = !catalogIds.has(valueId);
    // Claude Code can report family routes from environment settings even on a gateway cache miss.
    const reportsGatewayModel = gatewayValue
      ? customIds.has(valueId) || !catalogIds.has(resolvedId)
      : resolvedId !== "" &&
        (customIds.has(valueId) || customIds.has(resolvedId)) &&
        !catalogIds.has(resolvedId) &&
        !catalogIds.has(stripClaudeBackendDecoration(resolvedId));
    if (reportsGatewayModel && !isDefaultRow && !CLAUDE_CODE_FAMILY_ALIASES.has(valueId)) {
      hasNonCatalogModels = true;
    }
    const movedAlias =
      firstParty !== undefined &&
      (isDefaultRow || CLAUDE_CODE_FAMILY_ALIASES.has(valueId)) &&
      !customIds.has(valueId) &&
      !known.has(resolvedId) &&
      !known.has(firstParty.slug);
    if (!movedAlias && (isDefaultRow || ids.some((id) => known.has(id)))) continue;
    for (const id of ids) known.add(id);
    if (firstParty) known.add(firstParty.slug);
    const displayName = info.displayName.trim();
    const isCatalogName = movedAlias || firstParty?.name === `Claude ${displayName}`;
    const efforts = info.supportsEffort ? (info.supportedEffortLevels ?? []) : [];
    models.push({
      slug: movedAlias ? (info.resolvedModel ?? slug).trim() : slug,
      name: (isCatalogName ? firstParty?.name : displayName) || slug,
      isCustom: false,
      capabilities: {
        optionDescriptors: efforts.length
          ? [
              {
                id: "effort",
                label: "Reasoning",
                type: "select",
                // `default` is not an effort, so choosing it sends none and Claude Code picks.
                options: [
                  { id: "default", label: "Default", isDefault: true },
                  ...efforts.map((id) => ({ id, label: CLAUDE_EFFORT_LABELS[id] ?? id })),
                ],
              },
            ]
          : [],
      },
    });
  }
  return { models, hasNonCatalogModels };
}
