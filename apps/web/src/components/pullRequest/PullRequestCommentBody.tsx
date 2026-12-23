import type { ComponentProps } from "react";
import { cn } from "~/lib/utils";
import { PullRequestMarkdown } from "./PullRequestMarkdown";
export function PullRequestCommentBody({
  className,
  ...props
}: ComponentProps<typeof PullRequestMarkdown>) {
  return (
    <div className={cn("min-w-0", className)}>
      <PullRequestMarkdown {...props} />
    </div>
  );
}
