import type { PullRequestChangeBreakdown } from "@ntpo/contracts";
import { summarizeChangedFiles } from "@ntpo/shared/changedFileKind";
import type { ProviderFileStats } from "@ntpo/source-control-core/server/PullRequestProvider";

export function toChangeBreakdown(stats: ProviderFileStats): PullRequestChangeBreakdown {
  if (stats.truncated) return null;
  return summarizeChangedFiles(stats.files);
}
