import { assert, it } from "@effect/vitest";

import {
  repositoryPathFromRemoteUrl,
  transportSafeSourceControlErrorValue,
} from "./SourceControlProvider.ts";

it("removes URL credentials, query parameters, and fragments from error transport values", () => {
  assert.strictEqual(
    transportSafeSourceControlErrorValue(
      "https://user:secret@example.test/org/repo/pull/42?token=secret#discussion",
    ),
    "https://example.test/org/repo/pull/42",
  );
});

it.each([
  ["git@github.com:Sample-Tools/ntpo.git", "Sample-Tools/ntpo"],
  ["git@github.com:/Sample-Tools/ntpo.git", "Sample-Tools/ntpo"],
  ["github.com:Sample-Tools/ntpo.git", "Sample-Tools/ntpo"],
  ["github.com:/Sample-Tools/ntpo.git", "Sample-Tools/ntpo"],
  ["gitlab.com:T3Tools/platform/t3code", "T3Tools/platform/t3code"],
  ["hg::user@host:Owner/Repo.git", null],
  ["https://github.com/Sample-Tools/ntpo.git", "Sample-Tools/ntpo"],
  ["https://github.com/Sample-Tools/ntpo.git?view=compact", "Sample-Tools/ntpo"],
  ["https://github.com/Sample-Tools/ntpo.git#section", "Sample-Tools/ntpo"],
  ["C:/repos/t3code", null],
  ["file:///tmp/Sample-Tools/ntpo.git", null],
])("reads the repository path of %s", (remoteUrl, expected) => {
  assert.strictEqual(repositoryPathFromRemoteUrl(remoteUrl), expected);
});
