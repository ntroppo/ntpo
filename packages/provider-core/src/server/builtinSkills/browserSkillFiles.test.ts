import { describe, expect, it } from "@effect/vitest";
import { BROWSER_SKILL_CORE } from "./browser.ts";
import {
  BROWSER_SKILL_DIRECTORY,
  BROWSER_SKILL_FILE,
  browserSkillFiles,
  makeBrowserGuide,
} from "./browserSkillFiles.ts";

describe("browser skill files", () => {
  it("provides an installable guide with the resident core and site references", () => {
    const files = browserSkillFiles();
    expect(BROWSER_SKILL_DIRECTORY).toBe("browser");
    expect(BROWSER_SKILL_FILE).toBe("SKILL.md");
    expect(Object.keys(files).sort()).toEqual(["SKILL.md", "references/sites.md"]);
    const guide = files[BROWSER_SKILL_FILE]!;
    expect(guide).toMatch(/^---\nname: browser\ndescription: .+\n---\n/);
    expect(guide).toContain(BROWSER_SKILL_CORE);
    expect(BROWSER_SKILL_CORE).toContain("occluded");
    expect(guide).toContain("references/sites.md");
    expect(Buffer.byteLength(guide, "utf8")).toBeLessThan(12_000);
    expect(files["references/sites.md"]).toContain("environment-port");
    expect(files["references/sites.md"]).not.toContain("Naver:");
  });
});

describe("browser guide in results", () => {
  it("points each thread at the guide once", () => {
    const guide = makeBrowserGuide(() => "/state/skills/browser/SKILL.md");
    expect(guide("thread-a")).toBe(
      "Before more browser work, read the browser skill at /state/skills/browser/SKILL.md.",
    );
    expect(guide("thread-a")).toBeUndefined();
    expect(guide("thread-b")).toContain("/state/skills/browser/SKILL.md");
  });
});
