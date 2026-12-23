import { expect, it } from "vite-plus/test";
import { sourceRepositoryUrlProblems } from "./release-verify.ts";
import { readUserGuides, withoutSourceRepositoryLinks } from "./user-guides.ts";

it("bundled guides reject legacy URLs and keep the public clone URL", () => {
  const guides = readUserGuides(`${import.meta.dirname}/../..`);
  const problems = Object.entries(guides).flatMap(([id, text]) =>
    sourceRepositoryUrlProblems(id, text),
  );
  expect(problems).toEqual([]);
  expect(guides.install).toContain("https://github.com/ntroppo/ntpo");
});

it("strips every form release verification rejects and leaves release links alone", () => {
  const rejected = [
    "[issues](https://github.com/ntroppo/ntpo-releases/issues?q=is%3Aopen#top)",
    "[dev](http://GITHUB.COM/NTROPPO/NTPO-RELEASES#development)",
    "[bare](github.com/ntroppo/ntpo-releases)",
    "git clone git@github.com:ntroppo/ntpo-releases.git",
    "curl https://api.github.com/repos/ntroppo/ntpo-releases/releases",
    "see https://github.com/ntroppo/ntpo-releases.",
  ];
  for (const line of rejected) {
    expect(sourceRepositoryUrlProblems("before", line)).not.toEqual([]);
    const after = withoutSourceRepositoryLinks(line, "install");
    expect(sourceRepositoryUrlProblems(after, after)).toEqual([]);
  }
  expect(withoutSourceRepositoryLinks(rejected[0] ?? "", "install")).toBe("issues");
  expect(withoutSourceRepositoryLinks(rejected[3] ?? "", "install")).toBe(
    "git clone <repository URL: see https://github.com/ntroppo/ntpo/blob/main/docs/user/install.md>",
  );
  const kept = "[releases](https://github.com/ntroppo/ntpo/releases) ntroppo/ntpo";
  expect(withoutSourceRepositoryLinks(kept, "install")).toBe(kept);
});
