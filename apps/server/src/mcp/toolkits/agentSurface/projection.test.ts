import { expect, it } from "@effect/vitest";

import { projectValue } from "./projection.ts";

it("merges paths through nested arrays while retaining order, nulls and missing rows", () => {
  const threads = [
    { title: "One", status: "done", extra: 1, runs: [[{ id: 0, logs: "large" }]] },
    { title: "Two", status: null, runs: [] },
    { extra: 2 },
    null,
  ];
  expect(
    projectValue({ threads, total: 4 }, ["threads.title", "threads.status", "threads.runs.id"]),
  ).toEqual({
    threads: [
      { title: "One", status: "done", runs: [[{ id: 0 }]] },
      { title: "Two", status: null, runs: [] },
      {},
      null,
    ],
  });
});

it("keeps a selected parent in full regardless of duplicates or path order", () => {
  const data = [{ owner: { name: "A", active: false }, private: true }];
  for (const paths of [
    ["owner.name", "owner"],
    ["owner", "owner.name", "owner"],
  ]) {
    expect(projectValue(data, paths)).toEqual([{ owner: { name: "A", active: false } }]);
  }
  expect(projectValue(data, [])).toEqual([{}]);
});

it("selects only own keys and treats prototype names as data", () => {
  const value = { ["__proto__"]: { flag: true, other: 1 } };
  expect(projectValue(value, ["constructor", "toString", "__proto__.flag"])).toStrictEqual({
    ["__proto__"]: { flag: true },
  });
});
