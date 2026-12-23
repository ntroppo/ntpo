import type { PullRequestActor, PullRequestComment, PullRequestCommit } from "@ntpo/contracts";

export interface GitHubPullRequestActivity {
  readonly author: PullRequestActor | null;
  readonly comments: ReadonlyArray<PullRequestComment>;
  readonly commits: ReadonlyArray<PullRequestCommit>;
  readonly truncated: boolean;
}
