import { describe, expect, it } from "vite-plus/test";

import {
  extractRemoteResultFiles,
  filterLogPreviewLines,
  parseDelimitedResultPreview,
  parseLogTailPreview,
  RESULT_LOG_MAX_LINES,
  RESULT_TABLE_MAX_BYTES,
  RESULT_TABLE_MAX_COLS,
  RESULT_TABLE_MAX_ROWS,
} from "./remoteResultFilesModel";

const paths = (messageText: string, cwd?: string) =>
  extractRemoteResultFiles({ messageText, cwd }).map((entry) => entry.path);

describe("result files of a turn", () => {
  it("lists changed files first and keeps them over the message's mention", () => {
    expect(
      extractRemoteResultFiles({
        messageText: "See `out/new.csv` and [loss](out/loss.PNG).",
        turnFiles: [{ path: "./out/loss.PNG" }, { path: "src/train.py" }, { path: "a#1.svg" }],
      }),
    ).toEqual([
      { path: "out/loss.PNG", name: "loss.PNG", extension: ".png", kind: "image", source: "turn" },
      { path: "a#1.svg", name: "a#1.svg", extension: ".svg", kind: "svg", source: "turn" },
      { path: "out/new.csv", name: "new.csv", extension: ".csv", kind: "table", source: "message" },
    ]);
  });

  it("lists a JSON file only when the message mentions it", () => {
    const turnFiles = [
      { path: "package.json" },
      { path: "apps/web/TSCONFIG.JSON" },
      { path: "out/metrics.json" },
      { path: "out/steps.jsonl" },
    ];
    const listed = (messageText: string, maxFiles?: number) =>
      extractRemoteResultFiles({ messageText, turnFiles, maxFiles }).map(
        ({ path, source }) => `${source} ${path}`,
      );
    expect(listed("Done.")).toEqual(["turn out/steps.jsonl"]);
    expect(listed("Saved `out/metrics.json`.")).toEqual([
      "turn out/steps.jsonl",
      "message out/metrics.json",
    ]);
    expect(listed("Done.", 1)).toEqual(["turn out/steps.jsonl"]);
  });

  it("supports images, SVG, tables and logs, and nothing else", () => {
    const kinds = extractRemoteResultFiles({
      messageText:
        "a.png a.jpg a.jpeg a.webp a.gif a.svg a.csv a.tsv a.log a.jsonl a.json a.txt a.py a.csv.gz .png",
    }).map(({ extension, kind }) => `${extension} ${kind}`);
    expect(kinds).toEqual([
      ".png image",
      ".jpg image",
      ".jpeg image",
      ".webp image",
      ".gif image",
      ".svg svg",
      ".csv table",
      ".tsv table",
      ".log log",
      ".jsonl log",
      ".json log",
    ]);
  });

  it.each([
    ["[plot](out/a.png)", ["out/a.png"]],
    ['![plot](out/a.png "Loss curve")', ["out/a.png"]],
    ["![plot](<out/loss curve.png>)", ["out/loss curve.png"]],
    ["[plot](out/loss%20curve.png)", ["out/loss curve.png"]],
    ["[plot](out/run(1).png)", ["out/run(1).png"]],
    ["[`label.png`](out/a.png)", ["out/a.png"]],
    ["[![thumb](out/a.png)](out/b.svg)", ["out/a.png", "out/b.svg"]],
    ["[log](out/run.log?raw=1#L20)", ["out/run.log"]],
    ["[log](out/run.log:20:3)", ["out/run.log"]],
    ["Saved `./out/a.csv`", ["out/a.csv"]],
    ["Saved to out/a.csv, **out/b.tsv** and (c.json).", ["out/a.csv", "out/b.tsv", "c.json"]],
    ["결과/손실.png를 out\\win\\a.csv와 비교했어요.", ["결과/손실.png", "out/win/a.csv"]],
    ["A.csv a.csv a.csv ./a.csv", ["A.csv", "a.csv"]],
  ])("reads %j", (message, expected) => {
    expect(paths(message)).toEqual(expected);
  });

  it.each([
    "https://example.com/a.png",
    "https://example.com/x,b.png",
    "[a.png](https://example.com/a.png)",
    "![a](//cdn.example.com/a.png)",
    "![a](data:image/png;base64,AAAA/a.png)",
    "[a](file:///work/a.png) [b](ftp://host/b.csv) [c](mailto:me@host.json)",
    "`http://example.com/a.json`",
    "www.example.com/a.png example.com/a.png",
    "me@host.json user@host:/work/a.log",
    "[section](#a.png)",
    "../a.png out/../../a.png `out/../a.csv` [a](%2e%2e/a.png) ..\\a.png",
    "~/a.png",
    "`python plot.py --out a.png` `out/*.png` `$OUT/a.png` --out=a.png",
  ])("skips %j", (message) => {
    expect(paths(message)).toEqual([]);
  });

  it("ignores fenced code, up to the end when a fence is still open", () => {
    const message = [
      "before.png",
      "```sh",
      "cat a.csv",
      "~~~",
      "```",
      "between.png",
      "~~~~",
      "b.csv",
      "~~~",
      "c.csv",
      "~~~~",
      "- ```",
      "  d.csv",
      "  ```",
      "after.png",
      "```",
      "e.csv",
    ].join("\n");
    expect(paths(message)).toEqual(["before.png", "between.png", "after.png"]);
  });

  it("makes workspace paths relative and drops other absolute paths", () => {
    expect(
      paths("/work/app/out/a.png /work/app2/b.png /tmp/c.png C:/tmp/d.png", "/work/app/"),
    ).toEqual(["out/a.png"]);
    expect(paths("`c:\\work\\out\\a.png` D:\\work\\b.png /work/c.png", "C:\\work")).toEqual([
      "out/a.png",
    ]);
    expect(paths("/work/a.png C:\\work\\a.png")).toEqual([]);
  });

  it("stops at twelve files unless told otherwise", () => {
    const turnFiles = Array.from({ length: 10 }, (_, index) => ({ path: `turn-${index}.png` }));
    const messageText = "a.png b.png c.png";
    const capped = extractRemoteResultFiles({ messageText, turnFiles });
    expect(capped).toHaveLength(12);
    expect(capped.at(-1)?.path).toBe("b.png");
    expect(extractRemoteResultFiles({ messageText, turnFiles, maxFiles: 2 })).toHaveLength(2);
    expect(extractRemoteResultFiles({ messageText, turnFiles, maxFiles: 0 })).toEqual([]);
  });
});

describe("table preview", () => {
  it("reads quoted fields, CRLF rows and a byte order mark", () => {
    const text = '\uFEFFname,note\r\n"a, b","say ""hi"""\r\nc,"two\nlines"\r\n';
    expect(parseDelimitedResultPreview(text, ",")).toEqual({
      headers: ["name", "note"],
      rows: [
        ["a, b", 'say "hi"'],
        ["c", "two\nlines"],
      ],
      totalParsedRows: 2,
      truncated: false,
      totalColumns: 2,
      columnsTruncated: false,
      chartSpec: null,
    });
  });

  it("keeps the first columns of a wide table and reports how many there were", () => {
    const line = (prefix: string) =>
      Array.from({ length: 75 }, (_, index) => `${prefix}${index}`).join(",");
    const text = `${line("c")}\n${line("")}\n`;
    const preview = parseDelimitedResultPreview(text, ",");
    expect(preview).toMatchObject({ totalColumns: 75, columnsTruncated: true, truncated: false });
    expect(preview.headers).toHaveLength(RESULT_TABLE_MAX_COLS);
    expect(preview.headers.at(-1)).toBe("c59");
    expect(preview.rows[0]).toHaveLength(RESULT_TABLE_MAX_COLS);
    expect(parseDelimitedResultPreview(text, ",", { maxColumns: 75 })).toMatchObject({
      totalColumns: 75,
      columnsTruncated: false,
    });
  });

  it("charts numeric columns of a TSV", () => {
    expect(parseDelimitedResultPreview("run\tp95\na\t40ms\nb\t20ms", "\t").chartSpec).toEqual({
      kind: "bar",
      title: "p95",
      unit: "ms",
      items: [
        { label: "a", value: 40 },
        { label: "b", value: 20 },
      ],
    });
  });

  it("keeps the first rows and reports how many there were", () => {
    const text = `id,value\n${Array.from({ length: 201 }, (_, index) => `${index},1\n`).join("")}`;
    const preview = parseDelimitedResultPreview(text, ",");
    expect(preview.rows).toHaveLength(RESULT_TABLE_MAX_ROWS);
    expect(preview).toMatchObject({ totalParsedRows: 201, truncated: true });
    expect(parseDelimitedResultPreview(text, ",", { maxRows: 201 }).truncated).toBe(false);
  });

  it.each([
    // "가" is three bytes, so counting characters would keep the second row.
    ["a,b\n가,1\n나,2\n", 12, [["가", "1"]]],
    ["a,b\n1,2\n3,4\n", 10, [["1", "2"]]],
    ["a,b\n1,2\n3,4\n", 7, [["1", "2"]]],
    ["a,b\n1,2\n3,4\n", 8, [["1", "2"]]],
    ['a,b\n1,2\n3,"x\ny"\n', 13, [["1", "2"]]],
  ])("drops the row that %j cut at %i bytes leaves partial", (text, maxBytes, rows) => {
    expect(parseDelimitedResultPreview(text, ",", { maxBytes })).toMatchObject({
      rows,
      truncated: true,
    });
  });

  it("limits a table to 512 KiB by default", () => {
    const line = `${"x".repeat(1022)}\n`;
    const text = line.repeat(600);
    const preview = parseDelimitedResultPreview(text, ",", { maxRows: 1000 });
    expect(preview.truncated).toBe(true);
    expect(preview.totalParsedRows).toBe(Math.floor(RESULT_TABLE_MAX_BYTES / line.length) - 1);
  });

  it.each(["", "\n\n"])("has no table in %j", (text) => {
    expect(parseDelimitedResultPreview(text, ",")).toEqual({
      headers: [],
      rows: [],
      totalParsedRows: 0,
      truncated: false,
      totalColumns: 0,
      columnsTruncated: false,
      chartSpec: null,
    });
  });
});

describe("log preview", () => {
  it("keeps the last lines across newline styles", () => {
    expect(parseLogTailPreview("a\r\nb\rc\n\n", { maxLines: 2 })).toEqual({
      lines: ["c", ""],
      totalLines: 4,
      truncated: true,
    });
    expect(parseLogTailPreview("a\nb")).toEqual({
      lines: ["a", "b"],
      totalLines: 2,
      truncated: false,
    });
    expect(parseLogTailPreview("")).toEqual({ lines: [], totalLines: 0, truncated: false });
    expect(parseLogTailPreview("x\n".repeat(201)).lines).toHaveLength(RESULT_LOG_MAX_LINES);
  });

  it("filters lines without regard to case", () => {
    const lines = ["Epoch 1", "ERROR: oom", "epoch 2"];
    expect(filterLogPreviewLines(lines, " EPOCH ")).toEqual(["Epoch 1", "epoch 2"]);
    expect(filterLogPreviewLines(lines, "  ")).toBe(lines);
    expect(filterLogPreviewLines(lines, "none")).toEqual([]);
  });
});
