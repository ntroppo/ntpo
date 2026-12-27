import type { Link } from "../../../../../packages/research-workbench-core/src/loop.ts";
import type { Version } from "../../../../../packages/research-workbench-core/src/model.ts";
import { tr } from "./translations";

export function opensReview(link: Link) {
  return (
    ["compare", "decisions", "replies"].includes(link.panel) ||
    (link.panel === "read" && !!link.claimId)
  );
}

export const versionLabel = (v: Version, newest: boolean) =>
  [tr("버전") + " " + v.seq, v.created.slice(5, 10).replace("-", "/"), newest ? tr("최신") : ""]
    .filter(Boolean)
    .join(" · ");
