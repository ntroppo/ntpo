import { createFileRoute, redirect, useBlocker, useParams } from "@tanstack/react-router";
import { useRef } from "react";
import { SidebarInset } from "~/components/ui/sidebar";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { ReviewWorkbench } from "../research/workbench/App";
import { useResearchLocale } from "../research/i18n";

export const Route = createFileRoute("/_chat/review")({
  validateSearch: (input: Record<string, unknown>): { intent?: string; target?: string } => ({
    ...(typeof input.intent === "string" ? { intent: input.intent } : {}),
    ...(typeof input.target === "string" ? { target: input.target } : {}),
  }),
  beforeLoad: () => {
    if (!window.reviewBridge) throw redirect({ to: "/", replace: true });
  },
  component: ReviewWorkspace,
});

function ReviewWorkspace() {
  const navigate = Route.useNavigate();
  const { projectId } = useParams({ strict: false });
  const { intent, target } = Route.useSearch();
  const ko = useResearchLocale() === "ko";
  const flush = useRef<null | (() => Promise<boolean>)>(null);
  useBlocker({
    shouldBlockFn: async () => (flush.current ? !(await flush.current()) : false),
    enableBeforeUnload: false,
  });
  return (
    <SidebarInset>
      <div className="flex h-dvh min-h-0 min-w-0 flex-col overflow-hidden">
        <div
          {...workspaceAreaProps("review", 1, ko ? "보고서 검토" : "Review reports")}
          className="min-h-0 min-w-0 flex-1 overflow-hidden"
        >
          <ReviewWorkbench
            tabs
            key={JSON.stringify([projectId, intent, target])}
            entry={{ projectId, intent, target }}
            registerFlush={flush}
            chooseProject={(id, link) =>
              void (id
                ? navigate({
                    to: "/review/$projectId",
                    params: { projectId: id },
                    search: link ? { target: JSON.stringify(link) } : {},
                  })
                : navigate({ to: "/review", search: { intent: "list" } }))
            }
          />
        </div>
      </div>
    </SidebarInset>
  );
}
