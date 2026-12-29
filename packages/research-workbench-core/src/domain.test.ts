import { it, expect } from "vite-plus/test";
import {
  compare,
  controls,
  calculate,
  summarize,
  signed,
  checkDecision,
  span,
  csvRows,
  csvChunks,
  pointer,
  resolve,
  diffRows,
  numeric,
  sampleStudy,
  type Metric,
} from "./index.ts";
import { convert } from "./metricMath.ts";
import { redact, exportPlan } from "./handoff.ts";
const m = (value: number, unit = "ms"): Metric => ({
  value,
  unit,
  direction: "lower",
  conditions: {},
});
it("T06 restores quoted records, Korean UTF-8 spans and escaped pointers", () => {
  const text = 'a,b\r\n"1\r\n2","b""c"\r\n,0';
  expect([...csvRows(text)]).toHaveLength(3);
  expect(resolve(text, { kind: "csv_cell", record: 2, column: 2 })).toBe('b"c');
  expect(pointer({ "a/b": [{ "~": 0 }] }, "/a~1b/0/~0")).toBe(0);
  expect(() => pointer([], "/length")).toThrow();
  expect(resolve("가🚀 나", span("가🚀 나", 1, 3))).toBe("🚀");
  expect(["", "0", "n"].map((x) => numeric(x).kind)).toEqual(["missing", "number", "invalid"]);
  expect(() => resolve("", { kind: "image_region", x: 0.5, y: 0, h: 1, w: 1 })).toThrow();
});
it("T08/T09 blocks missing controls, batch mismatches and the first sample pair independently", () => {
  const [header, ...data] = [...csvRows(sampleStudy().csv)];
  const metrics = data.map((row) => ({
    ...m(Number(row[1])),
    conditions: Object.fromEntries(header!.map((key, i) => [key, row[i] ?? ""])),
  }));
  const [bad] = compare("latency", metrics[0]!, [metrics[1]!], ["model", "scope"]);
  expect(bad?.math).toBeNull();
  expect(bad?.checks.filter((c) => c.state === "mismatch").map((c) => c.key)).toEqual(["depth"]);
  const a = metrics[2]!,
    b = metrics[3]!;
  const [ok, wrong] = compare(
    "latency",
    a,
    [b, { ...b, conditions: { ...b.conditions, batch: "2" } }],
    ["model"],
  );
  expect(ok?.math).toMatchObject({ diff: 2, relative: 10, improvement: -10 });
  expect(wrong?.status).toBe("incompatible");
  expect(compare("latency", m(1), [m(2)], [])[0]?.status).toBe("incomplete");
});
it("allows a declared batch difference in an otherwise controlled latency comparison", () => {
  const conditions = Object.fromEntries(controls("latency").map((key) => [key, "1"]));
  const base = { ...m(20), conditions };
  const cand = { ...m(10), conditions: { ...conditions, batch: "2" } };
  const [result] = compare("latency", base, [cand], ["batch"]);
  expect(result?.status).toBe("comparable");
  expect(result?.checks.find((check) => check.key === "batch")?.state).toBe("intentional_diff");
  expect(result?.math?.speedup).toBe(2);
});
it("compares survey or statistics tables without a batch column as a general question", () => {
  const conditions = {
    dataset: "KLIPS 2019",
    model: "OLS",
    stat: "coefficient",
    scope: "full sample",
    repetition: "independent",
  };
  const base = { ...m(0.42, "coef"), direction: "higher" as const, conditions };
  const [general] = compare("general", base, [{ ...base, value: 0.47 }], []);
  expect(general?.status).toBe("comparable");
  expect(general?.checks.map((c) => c.key)).not.toContain("batch");
  expect(compare("latency", base, [{ ...base, value: 0.47 }], [])[0]?.status).toBe("incomplete");
});
it("T10/T11 preserves dimensions, direction and precision without averaging aggregates", () => {
  expect(calculate(m(0.012, "s"), m(9))).toMatchObject({
    improvement: expect.closeTo(25),
    speedup: expect.closeTo(4 / 3),
  });
  expect(calculate(m(0), m(3))).toMatchObject({ diff: 3, relative: null, speedup: null });
  expect(calculate(m(80, "%"), m(82, "%"))).toMatchObject({ diff: 2, unit: "%p", relative: 2.5 });
  expect(() => calculate(m(1, "ms/token"), m(2, "ms/req"))).toThrow();
  expect(signed(0.001)).toContain("미만");
  expect(() => summarize([1, 3], "independent", "p95")).toThrow();
  expect(summarize([1, 3], "repeated", "raw").mean).toBe(2);
});
it("T12 blocks unsupported decisions even if invoked directly", () => {
  const data = {
    kind: "comparison",
    status: "supported",
    scope: "A",
    reason: "",
    support: 1,
    counter: 0,
    questions: 0,
    control: false,
    comparisons: ["incomplete"],
  } as const;
  expect(() => checkDecision(data)).toThrow("INCOMPARABLE_PAIR");
  expect(() => checkDecision({ ...data, status: "needs_evidence" })).toThrow("QUESTION_REQUIRED");
  expect(() => checkDecision({ ...data, kind: "causal", comparisons: [] })).toThrow(
    "MISSING_SUPPORT",
  );
  expect(() => checkDecision({ ...data, comparisons: ["comparable"], counter: 1 })).toThrow(
    "UNRESOLVED_COUNTER",
  );
});
it("T14 distinguishes reordering from changed cells", () => {
  const a = [...csvRows(sampleStudy().csv)],
    b = [...csvRows(sampleStudy(2).csv)];
  expect(diffRows(a, [b[0]!, ...b.slice(1).reverse()], 0)).toMatchObject([{ id: "R4", column: 1 }]);
  expect(() => diffRows(a, b, 2)).toThrow("KEY_REQUIRED");
});
it("T16/T18 masks private text and refuses an incomplete plan", () => {
  expect(redact("host=lab1 secret=xyz 숨김 C:\\Users\\me", ["숨김"]).flags).toHaveLength(4);
  expect(() => exportPlan("id", 1, "?", ["a"], {}, false)).toThrow();
});

it("T06 preserves quotes and CRLF across every streaming boundary", () => {
  const input = 'id,value\r\na,"테스트""데이터\r\n줄"\r\nb,""';
  expect([...csvChunks([...input])]).toEqual([
    ["id", "value"],
    ["a", '테스트"데이터\r\n줄'],
    ["b", ""],
  ]);
  expect(() => [...csvChunks(['a,"', "b"])]).toThrow("INVALID_CSV");
});
it("masks quoted JSON credential values including spaces", () => {
  expect(redact('{"password":"example value","api_key":"other value"}').body).not.toContain(
    "value",
  );
});

it("rejects whitespace-only unit conversion", () => {
  expect(convert(5, " ", " ")).toBeNull();
});
