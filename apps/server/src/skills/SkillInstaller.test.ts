import * as NodeServices from "@effect/platform-node/NodeServices";
import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { describe, expect } from "vite-plus/test";

import * as ProcessRunner from "../processRunner.ts";
import { makeSkillInstaller } from "./SkillInstaller.ts";
import { parseSkillSource } from "./SkillSource.ts";

const manifest = (name: string) => `---\nname: ${name}\ndescription: Does ${name}.\n---\nBody\n`;

const fixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const runner = yield* ProcessRunner.ProcessRunner;
  const home = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-skill-install-" });
  const upstream = path.join(home, "upstream");
  const root = path.join(home, "skills");
  const write = Effect.fnUntraced(function* (file: string, text: string) {
    const target = path.join(home, file);
    yield* fs.makeDirectory(path.dirname(target), { recursive: true });
    yield* fs.writeFileString(target, text);
  });
  const git = (...args: string[]) =>
    runner
      .run({
        command: "git",
        args: ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
        cwd: upstream,
      })
      .pipe(Effect.map(({ stdout }) => stdout.trim()));
  const commit = Effect.fnUntraced(function* () {
    yield* git("add", "-A");
    yield* git("commit", "-qm", "change");
  });
  yield* fs.makeDirectory(upstream);
  yield* git("init", "-q", "-b", "main");
  const installer = makeSkillInstaller({
    globalSkillsDir: root,
    runner,
    home,
    remote: () => `file://${upstream}`,
  });
  const read = (file: string) => fs.readFileString(path.join(root, file));
  return { fs, path, home, upstream, root, write, git, commit, installer, read };
});

const layer = ProcessRunner.layer.pipe(Layer.provideMerge(NodeServices.layer));

describe("skill sources", () => {
  it("reads GitHub addresses and folders, and refuses everything else", () => {
    const read = (text: string) => parseSkillSource(text, "/home/me");
    const github = { kind: "github", repository: "acme/skills", ref: "HEAD", path: "" };
    expect(read(" https://github.com/acme/skills.git ")).toEqual(github);
    expect(read("acme/skills")).toEqual(github);
    expect(read("git@github.com:acme/skills.git")).toEqual(github);
    expect(read("https://github.com/acme/skills/tree/main/a%20b/c?tab=readme")).toEqual({
      ...github,
      ref: "main",
      path: "a b/c",
    });
    expect(read("https://github.com/acme/skills/blob/main/a/SKILL.md")).toEqual({
      ...github,
      ref: "main",
      path: "a",
    });
    expect(read("~/my skill")).toEqual({ kind: "folder", path: "/home/me/my skill" });
    for (const text of [
      "",
      "notes",
      "https://gitlab.com/acme/skills",
      "https://github.com/acme",
      "https://github.com/acme/skills/tree/main/../../etc",
      "https://github.com/acme/skills/tree/--upload-pack=x/a",
      "ext::sh -c id",
      "acme/..",
    ])
      expect(read(text), text).toBeUndefined();
  });
});

describe("skill installer", () => {
  it.effect("installs the inspected commit, then offers and applies a newer one", () =>
    Effect.gen(function* () {
      const { fs, path, root, write, git, commit, installer, read } = yield* fixture;
      yield* write("upstream/skills/papers/SKILL.md", manifest("Paper Notes"));
      yield* write("upstream/skills/papers/scripts/run.py", "print(1)\n");
      yield* write("upstream/.claude/skills/papers/SKILL.md", manifest("Paper Notes"));
      yield* write("upstream/.claude/skills/papers/scripts/run.py", "print(1)\n");
      yield* write("upstream/skills/other/SKILL.md", manifest("Other"));
      yield* commit();

      const seen = yield* installer.inspect("acme/skills");
      expect(seen.skills.map(({ path: at, status }) => [at, status])).toEqual([
        ["skills/other", "new"],
        ["skills/papers", "new"],
      ]);
      expect(seen.skills[1]).toMatchObject({
        name: "ntpo:papers",
        displayName: "Paper Notes",
        description: "Does Paper Notes.",
        counts: { document: 1, executable: 1, other: 0 },
        files: [
          { path: "scripts/run.py", kind: "executable" },
          { path: "SKILL.md", kind: "document" },
        ],
      });

      yield* write("upstream/skills/papers/scripts/run.py", "print(2)\n");
      yield* commit();
      yield* installer.install({ ...seen, paths: ["skills/papers"] });
      expect(yield* read("papers/scripts/run.py")).toBe("print(1)\n");
      expect(yield* fs.exists(path.join(root, "other"))).toBe(false);
      expect(yield* installer.origins(false)).toEqual([
        {
          name: "ntpo:papers",
          kind: "github",
          location: "acme/skills",
          source: "https://github.com/acme/skills/tree/HEAD/skills/papers",
          update: "none",
        },
      ]);

      const [origin] = yield* installer.origins(true);
      expect(origin?.update).toBe("available");
      const newer = yield* installer.inspect(origin?.source ?? "");
      expect(newer.skills.map(({ status }) => status)).toEqual(["update"]);
      yield* installer.install({ ...newer, paths: ["skills/papers"] });
      expect(yield* read("papers/scripts/run.py")).toBe("print(2)\n");

      yield* write("upstream/README.md", "Elsewhere\n");
      yield* commit();
      expect((yield* installer.origins(true))[0]?.update).toBe("none");
      yield* git("rm", "-rq", "skills/papers", ".claude");
      yield* commit();
      expect((yield* installer.origins(true))[0]?.update).toBe("unknown");
      expect(yield* fs.readDirectory(root)).toEqual(["papers"]);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("finds the branch when its name holds slashes", () =>
    Effect.gen(function* () {
      const { write, git, commit, installer, read } = yield* fixture;
      yield* write("upstream/README.md", "Main\n");
      yield* commit();
      yield* git("checkout", "-qb", "feature/next");
      yield* write("upstream/a/SKILL.md", manifest("A"));
      yield* commit();
      yield* git("checkout", "-q", "main");
      const seen = yield* installer.inspect("https://github.com/acme/skills/tree/feature/next/a");
      expect(seen.source).toBe("https://github.com/acme/skills/tree/feature%2Fnext/a");
      yield* installer.install({ ...seen, paths: ["a"] });
      expect(yield* read("a/SKILL.md")).toContain("Body");
      expect((yield* installer.origins(true))[0]?.update).toBe("none");
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("never replaces another skill or installs one that holds links", () =>
    Effect.gen(function* () {
      const { fs, path, upstream, write, commit, installer, read } = yield* fixture;
      yield* write("skills/mine/SKILL.md", "Written by hand");
      yield* write("upstream/mine/SKILL.md", manifest("Mine"));
      yield* write("upstream/linked/SKILL.md", manifest("Linked"));
      yield* fs.symlink("/etc/passwd", path.join(upstream, "linked", "secrets"));
      yield* commit();
      const seen = yield* installer.inspect("acme/skills");
      expect(seen.skills.map(({ path: at, status }) => [at, status])).toEqual([
        ["linked", "blocked"],
        ["mine", "taken"],
      ]);
      for (const paths of [["mine"], ["linked"], ["../mine"], []])
        expect((yield* Effect.flip(installer.install({ ...seen, paths }))).reason).toBe("changed");
      expect(yield* read("mine/SKILL.md")).toBe("Written by hand");
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("links a local folder so that edits there apply", () =>
    Effect.gen(function* () {
      const { home, path, write, installer, read } = yield* fixture;
      yield* write("work/실험 정리/SKILL.md", manifest("Lab Notes"));
      const seen = yield* installer.inspect("~/work");
      expect(seen.skills.map(({ name, status }) => [name, status])).toEqual([
        ["ntpo:lab-notes", "new"],
      ]);
      yield* installer.install({ ...seen, paths: ["실험 정리"] });
      yield* write("work/실험 정리/SKILL.md", "Edited");
      expect(yield* read("lab-notes/SKILL.md")).toBe("Edited");
      expect(yield* installer.origins(true)).toEqual([
        {
          name: "ntpo:lab-notes",
          kind: "folder",
          location: path.join(home, "work", "실험 정리"),
          update: "none",
        },
      ]);
      expect((yield* installer.inspect("~/work")).skills[0]?.status).toBe("installed");
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("says why an address cannot be used", () =>
    Effect.gen(function* () {
      const { write, commit, installer } = yield* fixture;
      yield* write("upstream/README.md", "No skills\n");
      yield* commit();
      const reason = (address: string) =>
        Effect.flip(installer.inspect(address)).pipe(Effect.map((error) => error.reason));
      expect(yield* reason("https://example.com/x")).toBe("invalid-source");
      expect(yield* reason("~/missing")).toBe("not-found");
      expect(yield* reason("https://github.com/acme/skills/tree/nope/a")).toBe("not-found");
      expect(yield* reason("acme/skills")).toBe("no-skills");
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );
});
