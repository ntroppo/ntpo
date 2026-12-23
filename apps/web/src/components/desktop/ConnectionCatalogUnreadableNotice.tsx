import {
  ConnectionCatalogDocument,
  EMPTY_CONNECTION_CATALOG_DOCUMENT,
} from "@ntpo/client-runtime/platform";
import type { DesktopConnectionCatalogUnreadable } from "@ntpo/contracts";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useEffect, useState } from "react";

import { requestConfirmDialog } from "../../confirmDialog";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "../ui/alert";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";

const TITLE = "Saved environments couldn't be unlocked";
const encodeCatalog = Schema.encodeSync(Schema.fromJsonString(ConnectionCatalogDocument));

function useConnectionCatalogUnreadable() {
  const [unreadable, setUnreadable] = useState<DesktopConnectionCatalogUnreadable | null>(null);
  useEffect(() => {
    const read = window.desktopBridge?.getConnectionCatalogUnreadable;
    if (read === undefined) return;
    let active = true;
    void read()
      .then((value) => {
        if (active) setUnreadable(value);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  return unreadable;
}

let toastShown = false;

export function ConnectionCatalogUnreadableToast() {
  const unreadable = useConnectionCatalogUnreadable();
  const navigate = useNavigate();
  useEffect(() => {
    if (unreadable === null || toastShown) return;
    toastShown = true;
    const id = toastManager.add({
      type: "error",
      title: TITLE,
      description:
        unreadable.reason === "locked"
          ? "Another ntpo app saved them with a key this app can't read. ntpo kept the file and did not change it."
          : "The saved environments file is damaged. ntpo kept the file and did not change it.",
      timeout: 0,
      actionProps: {
        children: "Open Connections",
        onClick: () => {
          toastManager.close(id);
          void navigate({ to: "/settings/connections" });
        },
      },
    });
  }, [navigate, unreadable]);
  return null;
}

export function ConnectionCatalogUnreadableAlert() {
  const unreadable = useConnectionCatalogUnreadable();
  const [startingFresh, setStartingFresh] = useState(false);
  if (unreadable === null) return null;

  const startFresh = async () => {
    const save = window.desktopBridge?.setConnectionCatalog;
    if (save === undefined || unreadable.backupPath === null) return;
    const message = [
      "Start with no saved environments?",
      `ntpo replaces the unreadable file with an empty list and keeps its copy at ${unreadable.backupPath}.`,
    ].join("\n");

    const confirmed = await (requestConfirmDialog(message, { variant: "destructive" }) ??
      Promise.resolve(window.confirm(message)));
    if (!confirmed) return;
    setStartingFresh(true);
    const replaceCatalog = async () => {
      const stored = await save(encodeCatalog(EMPTY_CONNECTION_CATALOG_DOCUMENT), null);
      if (stored === "conflict") {
        throw new Error("Another app changed the saved environments. Reload and try again.");
      }
      if (!stored) {
        throw new Error("Secure storage is unavailable.");
      }

      window.location.reload();
    };
    await replaceCatalog().catch((error: unknown) => {
      setStartingFresh(false);
      toastManager.add({
        type: "error",
        title: "Could not start fresh",
        description: error instanceof Error ? error.message : String(error),
      });
    });
  };

  return (
    <Alert variant="error" controlAlignment="first-line">
      <AlertTitle>{TITLE}</AlertTitle>
      <AlertDescription>
        <p>
          {unreadable.reason === "locked"
            ? "Another ntpo app, such as a preview or a dev build, saved them with a key this app can't read."
            : "The saved environments file is damaged."}{" "}
          The file is unchanged at <code className="break-all">{unreadable.catalogPath}</code>
          {unreadable.backupPath === null ? (
            ". ntpo could not make a copy of it, so it will not replace the file."
          ) : (
            <>
              , and a copy is at <code className="break-all">{unreadable.backupPath}</code>.
            </>
          )}
        </p>
        {unreadable.reason === "locked" ? (
          <p>
            To get them back, quit and reopen ntpo, then choose Allow when your system asks to use
            the other ntpo app's key. You can also open them in the ntpo app that saved them.
          </p>
        ) : (
          <p>To continue, start fresh and add your environments again.</p>
        )}
      </AlertDescription>
      {unreadable.backupPath === null ? null : (
        <AlertAction>
          <Button
            size="sm"
            variant="outline"
            disabled={startingFresh}
            onClick={() => void startFresh()}
          >
            {startingFresh ? "Starting fresh…" : "Start fresh"}
          </Button>
        </AlertAction>
      )}
    </Alert>
  );
}
