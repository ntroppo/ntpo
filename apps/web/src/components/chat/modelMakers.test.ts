import { describe, expect, it } from "vite-plus/test";

import { groupModelsByMaker, readableModelName } from "./modelMakers";

describe("readableModelName", () => {
  it.each([
    ["anthropic/claude-Opus-4-8", "Claude Opus 4.8"],
    ["anthropic/claude-Fable-5", "Claude Fable 5"],
    ["claude-opus-4-20250514", "Claude Opus 4 20250514"],
    ["GPT-6-Astra", "GPT-6 Astra"],
    ["GPT-6.1-Sol", "GPT-6.1 Sol"],
    ["gpt-oss-120b", "gpt-oss-120b"],
    ["Aion-3.0-Mini", "Aion-3.0-Mini"],
    ["GPT-6.1 Terra", "GPT-6.1 Terra"],
    ["Claude Haiku 4.5 (latest)", "Claude Haiku 4.5 (latest)"],
  ])("shows %s as %s", (name, expected) => {
    expect(readableModelName(name)).toBe(expected);
  });
});

describe("groupModelsByMaker", () => {
  const grouped = (driverKind: string, slugs: string[]) =>
    groupModelsByMaker(slugs.map((slug) => ({ slug, driverKind })))?.map(({ maker, models }) => [
      maker,
      models.map((model) => model.slug),
    ]);

  it("lists an agent's own models before the ones it reaches from other makers", () => {
    expect(grouped("codex", ["anthropic/claude-opus-4-8", "gpt-6-astra", "gpt-6-luna"])).toEqual([
      ["OpenAI", ["gpt-6-astra", "gpt-6-luna"]],
      ["Anthropic", ["anthropic/claude-opus-4-8"]],
    ]);
  });

  it("names the maker of a model reached through a router, well-known ones first", () => {
    expect(
      grouped("opencode", [
        "openrouter/aion-labs/aion-3.5",
        "openrouter/~anthropic/claude-fable-latest",
        "openrouter/openai/gpt-6",
        "openrouter/anthropic/claude-fable-5",
      ]),
    ).toEqual([
      ["OpenAI", ["openrouter/openai/gpt-6"]],
      [
        "Anthropic",
        ["openrouter/~anthropic/claude-fable-latest", "openrouter/anthropic/claude-fable-5"],
      ],
      ["Aion Labs", ["openrouter/aion-labs/aion-3.5"]],
    ]);
  });

  it("adds no headings when one maker made everything", () => {
    expect(grouped("claudeAgent", ["claude-opus-5-5", "claude-haiku-5-5"])).toBeUndefined();
  });
});
