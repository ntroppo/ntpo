import { readLocalApi } from "../../localApi";

import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@ntpo/client-runtime/state/runtime";

import { sourceControlClients } from "@ntpo/client-runtime/source-control-clients";
import { readPairingAppLink } from "@ntpo/shared/mobilePairingLink";
import { promptLinkAppPath } from "@ntpo/shared/promptLinks";
import { resolveRemotePairingTarget } from "@ntpo/shared/remote";
import { useRouter } from "@tanstack/react-router";
import * as Effect from "effect/Effect";
import { Atom, AtomRegistry } from "effect/reactivity";
import * as Stream from "effect/Stream";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { requestConfirmDialog } from "../../confirmDialog";
import { environmentCatalog } from "../../connection/catalog";
import { connectPairing } from "../../connection/onboarding";

import { useClientSettings } from "../../hooks/useSettings";
import { useOpenChangeRequestLink } from "../../lib/openPullRequestLink";
import { isLocalEnvironmentDisabled } from "../../localEnvironment";

import { appAtomRegistry } from "../../rpc/atomRegistry";

import { usePrimaryEnvironment } from "../../state/environments";

import { allReachableShellsLiveAtom } from "../../state/shell";
import { useAtomCommand } from "../../state/use-atom-command";

import { stackedThreadToast, toastManager } from "../ui/toast";
import { isPairingLinkSpent, markPairingLinkSpent } from "./spentPairingLinks";

const externalClick = {
  preventDefault() {},
  stopPropagation() {},
  metaKey: false,
  ctrlKey: false,
};

const projectDiscoverySettledAtom = Atom.make((get) => {
  if (get(allReachableShellsLiveAtom)) return true;
  const catalog = get(environmentCatalog.catalogValueAtom);
  return catalog.isReady && catalog.entries.size === 0 && isLocalEnvironmentDisabled();
}).pipe(Atom.withLabel("web-desktop-link-project-discovery-settled"));

const projectsSettled = (): Promise<void> =>
  Effect.runPromise(
    AtomRegistry.toStream(appAtomRegistry, projectDiscoverySettledAtom).pipe(
      Stream.filter((settled) => settled),
      Stream.runHead,
      Effect.asVoid,
    ),
  );

export function DesktopWebLinkCoordinator() {
  const router = useRouter();
  const primaryEnvironment = usePrimaryEnvironment();
  const openPullRequestsInApp = useClientSettings((settings) => settings.pullRequestLinksOpenInApp);
  const openChangeRequest = useOpenChangeRequestLink();
  const connectPairingEnvironment = useAtomCommand(connectPairing, { reportFailure: false });
  const queueRef = useRef(Promise.resolve());
  const webLinks = window.desktopBridge?.webLinks;

  const [localEnvironmentDisabled] = useState(isLocalEnvironmentDisabled);

  const ready =
    webLinks !== undefined &&
    (localEnvironmentDisabled ||
      (primaryEnvironment?.connection.phase === "connected" &&
        primaryEnvironment.serverConfig !== null));

  const reportFailure = (url: string, description = url) =>
    toastManager.add(
      stackedThreadToast({ type: "error", title: "Could not open the link", description }),
    );

  const reportPairingFailure = (error: unknown) =>
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: "Could not add backend",
        description: error instanceof Error ? error.message : "Failed to add backend.",
      }),
    );

  const pairFromLink = async (pairingUrl: string) => {
    if (isPairingLinkSpent(pairingUrl)) return;

    let origin: string;
    try {
      origin = new URL(resolveRemotePairingTarget({ pairingUrl }).httpBaseUrl).origin;
    } catch (error) {
      reportPairingFailure(error);
      return;
    }
    const confirmed = (await requestConfirmDialog(`Add the device at ${origin}?`)) ?? false;
    if (!confirmed) return;
    const result = await connectPairingEnvironment({ pairingUrl });
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) reportPairingFailure(squashAtomCommandFailure(result));
      return;
    }
    markPairingLinkSpent(pairingUrl);
    toastManager.add({
      type: "success",
      title: "Device added",
      description: "This device is saved and will reconnect when ntpo starts.",
    });
  };

  const openLink = useEffectEvent(async (url: string) => {
    const pairingUrl = readPairingAppLink(url);
    if (pairingUrl !== null) {
      await pairFromLink(pairingUrl);
      return;
    }
    const appPath = promptLinkAppPath(url);
    if (appPath !== null) {
      await router.navigate({ href: appPath });
      return;
    }
    if (openChangeRequest(externalClick, url)) return;
    if (!/^https?:\/\//i.test(url)) {
      reportFailure(url);
      return;
    }
    const api = readLocalApi();
    if (!api) {
      reportFailure(url);
      return;
    }
    try {
      await api.shell.openExternal(url);
    } catch (error) {
      reportFailure(url, error instanceof Error ? error.message : url);
    }
  });

  const receiveLink = useEffectEvent((url: string) => {
    const hold =
      openPullRequestsInApp && sourceControlClients.parseChangeRequestUrl(url) !== null
        ? projectsSettled()
        : Promise.resolve();
    void hold.then(() => {
      queueRef.current = queueRef.current.then(() => openLink(url)).catch(() => undefined);
    });
  });

  useEffect(() => {
    if (!ready || webLinks === undefined) return;
    let subscribed = true;
    const unsubscribe = webLinks.onOpen(receiveLink);
    queueMicrotask(() => {
      if (subscribed) void webLinks.setReady(true).catch(() => undefined);
    });
    return () => {
      subscribed = false;
      void webLinks.setReady(false).catch(() => undefined);
      unsubscribe();
    };
  }, [ready, webLinks]);

  return null;
}
