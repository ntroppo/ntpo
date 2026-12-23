import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { NotePath } from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { NotesPage } from "../notes/NotesPage";

const isNotePath = Schema.is(NotePath);

export const Route = createFileRoute("/_chat/notes")({
  beforeLoad: () => {
    if (!isNtpoFeatureEnabled("notes")) throw redirect({ to: "/", replace: true });
  },
  validateSearch: (search: Record<string, unknown>): { path?: string; create?: boolean } => ({
    ...(isNotePath(search.path) ? { path: search.path } : {}),
    ...(search.create === true ? { create: true } : {}),
  }),
  component: NotesRoute,
});
function NotesRoute() {
  return <NotesPage {...Route.useSearch()} />;
}
