import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { scopeThreadRef, scopedThreadKey } from "@ntpo/client-runtime/environment";
import { useContext } from "react";
import type { HomeReturnThread } from "~/components/sidebar/homeReturnThread";
import { Columns2Icon } from "~/components/solar";
import { Toggle } from "~/components/ui/toggle";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useThreadRouteRef } from "~/hooks/useThreadRouteTarget";
import { fleetPageEnvironmentsAtom } from "~/state/fleet";
import { environmentThreadShells } from "~/state/threads";
import { useResearchLocale } from "../i18n";
import { type DesignNavigation, useDesignNavigation } from "./designView";
import { useDualPaneSplitStore } from "./dualPaneSplitStore";
import { isSplitThread, splitCandidates } from "./splitThreads";

type OpenTabs = ReadonlyArray<{ readonly target: HomeReturnThread }>;

/** Only a conversation has a canvas to split, so the tab strip on other pages leaves this out. */
export function DualPaneSplitToggle({ open }: { readonly open: OpenTabs }) {
  const navigation = useDesignNavigation();
  return navigation ? <SplitToggle open={open} navigation={navigation} /> : null;
}

function SplitToggle({
  open,
  navigation,
}: {
  readonly open: OpenTabs;
  readonly navigation: DesignNavigation;
}) {
  const ko = useResearchLocale() === "ko";
  const registry = useContext(RegistryContext);
  const enabled = useDualPaneSplitStore((state) => state.enabled);
  const main = useThreadRouteRef();
  const mainKey = main && scopedThreadKey(main);
  const available = useAtomValue(environmentThreadShells.navigationThreadShellsAtom, (shells) =>
    shells.some(
      (shell) =>
        isSplitThread(shell) &&
        scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id)) !== mainKey,
    ),
  );
  if (!available && !enabled) return null;
  const pressed = enabled && navigation.view === "chat";
  const toggle = () => {
    // The experiment design takes the same space, so the split comes back with the chat.
    if (navigation.view !== "chat") {
      navigation.chat();
      if (enabled) return;
    }
    useDualPaneSplitStore.getState().toggleSplit(
      splitCandidates({
        shells: registry.get(environmentThreadShells.navigationThreadShellsAtom),
        openThreadKeys: open.flatMap(({ target }) =>
          target.kind === "server" ? [`${target.environmentId}:${target.threadId}`] : [],
        ),
        environments: registry.get(fleetPageEnvironmentsAtom),
      }),
      mainKey,
    );
  };
  const label = ko ? "2분할" : "Split";
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="hidden shrink-0 @xs/workspace-strip:flex" />}>
        <Toggle
          pressed={pressed}
          onPressedChange={toggle}
          aria-label={label}
          variant="ghost"
          size="xs"
        >
          <Columns2Icon aria-hidden />
          <span className="hidden @lg/workspace-strip:inline">{label}</span>
        </Toggle>
      </TooltipTrigger>
      <TooltipPopup side="bottom">
        {ko ? "두 대화를 나란히 봐요" : "See two conversations side by side"}
      </TooltipPopup>
    </Tooltip>
  );
}
