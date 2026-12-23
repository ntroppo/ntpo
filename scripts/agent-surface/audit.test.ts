// @effect-diagnostics nodeBuiltinImport:off - the audit reads source text through node:fs.
import { expect, it, vi } from "vite-plus/test";

const shifted = vi.hoisted(() => ({ on: false }));
const read = vi.hoisted(() => new Set<string>());

// Every source and doc file the audit reads gains a blank first line, so every line it could cite moves.
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const readFileSync = ((file: unknown, ...rest: ReadonlyArray<unknown>) => {
    read.add(String(file));
    const text = (actual.readFileSync as (...args: ReadonlyArray<unknown>) => unknown)(
      file,
      ...rest,
    );
    return shifted.on && typeof text === "string" && /\.(ts|tsx|md)$/.test(String(file))
      ? "\n" + text
      : text;
  }) as typeof actual.readFileSync;
  return { ...actual, default: { ...actual, readFileSync }, readFileSync };
});

const renderAudit = async (shift: boolean) => {
  shifted.on = shift;
  vi.resetModules();
  const inventory = await import("./inventory.ts");
  const { render } = await import("./audit.ts");
  return {
    page: render(await inventory.collectInventory()),
    firstLine: inventory.readLines("apps/server/src/mcp/McpHttpServer.ts")[0],
  };
};

it("renders a byte-identical audit when every line of every cited file moves (#1017)", async () => {
  const before = await renderAudit(false);
  const after = await renderAudit(true);
  expect(after.firstLine).toBe("");
  expect(before.firstLine).not.toBe("");
  expect(after.page).toBe(before.page);
});

it("check:changed selects the audit for every file the audit reads (#2926)", async () => {
  read.clear();
  await renderAudit(false);
  const { agentSurfaceCheckSteps } = await import("./auditInputs.ts");
  const { rel } = await import("./inventory.ts");
  const files = [...read]
    .map(rel)
    .filter((file) => !file.startsWith("..") && !file.split("/").includes("node_modules"));
  expect(files).toContain("docs/user/install.md");
  expect(files.filter((file) => agentSurfaceCheckSteps([file]).length === 0)).toEqual([]);
});

it("refuses to measure a served catalog that lists a tool twice or leaves one out", async () => {
  const { servedInputFor, servedInputSchemas } = await import("./inventory.ts");
  const { agentSurfaceRegistry } = await import("@ntpo/contracts/agentSurface");
  const name = agentSurfaceRegistry["storage.usage"].name;
  expect(name.startsWith("ntpo_storage_")).toBe(true);
  const tool = { name, inputSchema: { type: "object" } };
  expect(() => servedInputSchemas([tool, tool])).toThrow(`lists ${name} twice`);
  expect(() => servedInputFor(servedInputSchemas([tool]), "ntpo_missing")).toThrow(
    "has no tool ntpo_missing",
  );
});

it("accepts documented CLI dispatch paths and boolean negation without masking invalid flags", async () => {
  shifted.on = false;
  vi.resetModules();
  const { collectCli } = await import("./inventory.ts");
  const { checkCliMention } = await import("./cliDrift.ts");
  const cli = await collectCli();
  const mention = (text: string) => ({ text, ref: { path: "docs/example.md", line: 1 } });

  for (const command of [
    "ntpo service install --no-start",
    "ntpo storage --dry-run",
    "ntpo storage --clean",
    "ntpo cua-lease-proxy --control",
    "ntpo provider sync --json",
  ]) {
    expect(checkCliMention(mention(command), cli), command).toBeNull();
  }
  for (const command of [
    "ntpo service install --no-base-dir",
    "ntpo storage --erase",
    "ntpo cua-lease-proxy --erase",
    "ntpo provider sync --erase",
    "ntpo operation wait --erase",
    "ntpo provider sync --query x",
    "ntpo operation wait --detail full",
  ]) {
    expect(checkCliMention(mention(command), cli), command).not.toBeNull();
  }
});

it("renders current CLI registry descriptions for Connect and client revocation", async () => {
  shifted.on = false;
  vi.resetModules();
  const { collectInventory } = await import("./inventory.ts");
  const { render } = await import("./audit.ts");
  const inventory = await collectInventory();
  const descriptions = new Map([
    ["ntpo connect", "Connect requires local browser approval in this build."],
    ["ntpo auth client revoke", "Revoke the selected client credential."],
  ]);
  const page = render({
    ...inventory,
    cli: inventory.cli.map((entry) => ({
      ...entry,
      description: descriptions.get(entry.path.join(" ")) ?? entry.description,
    })),
  });
  for (const description of descriptions.values()) expect(page).toContain(description);
  expect(page.split("\n").find((line) => line.includes("ntpo Connect availability"))).toContain(
    "apps/server/src/binCli.ts",
  );
  expect(page).not.toContain("ntpo connect login");
  expect(page).not.toContain('so its help begins "Revoke a session."');
  expect(page).not.toContain("(not found)");
});

it("the check refuses a regenerated audit whose citation lost its source", async () => {
  shifted.on = false;
  vi.resetModules();
  const { collectInventory } = await import("./inventory.ts");
  const { render } = await import("./audit.ts");
  const { unresolvedCitations } = await import("./citations.ts");
  const inventory = await collectInventory();
  expect(unresolvedCitations(render(inventory))).toEqual([]);
  const page = render({
    ...inventory,
    cli: inventory.cli.map((entry) => ({ ...entry, source: null })),
  });
  const lines = page.split("\n");
  const unresolved = unresolvedCitations(page);
  expect(unresolved.length).toBeGreaterThan(0);
  for (const line of unresolved) expect(lines[line - 1]).toContain("(not found)");
});
