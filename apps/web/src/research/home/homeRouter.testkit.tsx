import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  useSearch,
} from "@tanstack/react-router";
import { startMainAppLocationTracking } from "~/components/sidebar/mainAppLocation";
import { OpenWorkspaces } from "../shell/OpenWorkspaces";
import { ReviewWorkbench } from "../workbench/App";
import { ResearchHome } from "./ResearchHome";

export function launch(path = "/") {
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/",
        component: () => <ResearchHome onDefaultChat={() => {}} />,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/review",
        component: function ReviewRoute() {
          const { intent, target } = useSearch({ strict: false });
          return <ReviewWorkbench entry={{ projectId: undefined, intent, target }} />;
        },
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/$environmentId/$threadId",
        component: () => (
          <>
            <OpenWorkspaces />
            <Link to="/">홈으로 돌아가기</Link>
          </>
        ),
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
    disableGlobalCatchBoundary: true,
  });
  const key = "ntpo:home-return-thread:v1";
  const previous = localStorage.getItem(key);
  const tabsKey = "ntpo:workspace-tabs:v1";
  const previousTabs = localStorage.getItem(tabsKey);
  localStorage.removeItem(tabsKey);
  const viewKey = "ntpo:last-study-view:v1";
  const previousView = localStorage.getItem(viewKey);
  localStorage.setItem(
    key,
    JSON.stringify({ kind: "server", environmentId: "local", threadId: "last" }),
  );
  const stop = startMainAppLocationTracking(router);
  return {
    router,
    [Symbol.dispose]: () => {
      stop();
      if (previousTabs === null) localStorage.removeItem(tabsKey);
      else localStorage.setItem(tabsKey, previousTabs);
      if (previousView === null) localStorage.removeItem(viewKey);
      else localStorage.setItem(viewKey, previousView);
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    },
  };
}
