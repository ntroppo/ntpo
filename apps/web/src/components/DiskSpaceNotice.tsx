import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@ntpo/contracts";
import { useNavigate } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import { useEffect } from "react";

import { HardDriveIcon } from "~/components/solar";
import { formatBytes } from "~/lib/formatBytes";
import { useResearchLocale } from "~/research/i18n";
import { useEnvironment, useEnvironmentIdentities } from "~/state/environments";
import { notableDiskPath } from "./chat/remoteDiskGuard";
import { type DiskWarning, reportedDiskWarningAtom } from "./chat/threadHost";
import { Button } from "./ui/button";

type Notice = {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly disk: DiskWarning;
  readonly canManageStorage: boolean;
  readonly closed: boolean;
};

// A closed notice stays listed, so a machine is not warned about twice even without storage.
const noticesAtom = Atom.make<ReadonlyArray<Notice>>([]).pipe(
  Atom.keepAlive,
  Atom.withLabel("disk-space-notices"),
);

export const diskNoticeShownKey = (environmentId: string) =>
  "ntpo:disk-notice-shown:" + environmentId;
const wasShown = (environmentId: EnvironmentId) => {
  try {
    return window.localStorage.getItem(diskNoticeShownKey(environmentId)) !== null;
  } catch {
    return false;
  }
};
const markShown = (environmentId: EnvironmentId) => {
  try {
    window.localStorage.setItem(diskNoticeShownKey(environmentId), "1");
  } catch {}
};

/** Warns about a machine's low disk once on this client, however often it is read or gets worse. */
export function useDiskSpaceNotice(
  environmentId: EnvironmentId | null,
  label: string,
  disk: DiskWarning | null,
  canManageStorage: boolean,
) {
  const setNotices = useAtomSet(noticesAtom);
  // oxlint-disable-next-line ntpo/react-effect-budget -- A reading from the machine raises the notice, not anything the person does.
  useEffect(() => {
    if (environmentId === null || disk === null || wasShown(environmentId)) return;
    setNotices((notices) =>
      notices.some((notice) => notice.environmentId === environmentId)
        ? notices
        : [...notices, { environmentId, label, disk, canManageStorage, closed: false }],
    );
  }, [environmentId, label, disk, canManageStorage, setNotices]);
}

function ReportedDisk({
  environmentId,
  label,
}: {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}) {
  useDiskSpaceNotice(
    environmentId,
    label,
    useAtomValue(reportedDiskWarningAtom(environmentId)),
    true,
  );
  return null;
}

function EnvironmentDisk(props: { readonly environmentId: EnvironmentId; readonly label: string }) {
  const environment = useEnvironment(props.environmentId);
  return environment?.serverConfig?.environment.capabilities.storageUsage === true ? (
    <ReportedDisk {...props} />
  ) : null;
}

export function DiskSpaceNotices() {
  const identities = useEnvironmentIdentities();
  const [notices, setNotices] = useAtom(noticesAtom);
  const notice = notices.find((item) => !item.closed);
  return (
    <>
      {identities.map(({ environmentId, label }) => (
        <EnvironmentDisk key={environmentId} environmentId={environmentId} label={label} />
      ))}
      {notice ? (
        <DiskSpaceCard
          key={notice.environmentId}
          notice={notice}
          onClose={() =>
            setNotices((current) =>
              current.map((item) =>
                item.environmentId === notice.environmentId ? { ...item, closed: true } : item,
              ),
            )
          }
        />
      ) : null}
    </>
  );
}

function DiskSpaceCard({
  notice: { environmentId, label, disk, canManageStorage },
  onClose,
}: {
  readonly notice: Notice;
  readonly onClose: () => void;
}) {
  const ko = useResearchLocale() === "ko";
  const navigate = useNavigate();
  // oxlint-disable-next-line ntpo/react-effect-budget -- Counts as shown once the window is really on screen.
  useEffect(() => {
    const mark = () => {
      if (document.visibilityState === "visible") markShown(environmentId);
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [environmentId]);

  const free = formatBytes(disk.availableBytes);
  const total = formatBytes(disk.totalBytes);
  const path = notableDiskPath(disk.path);
  return (
    <aside
      aria-label={ko ? "디스크 경고" : "Disk warning"}
      className="fixed right-3 bottom-12 z-40 w-86 max-w-[calc(100vw-1.5rem)] rounded-xl border border-foreground/10 bg-popover p-4 text-popover-foreground shadow-lg motion-safe:transition-all motion-safe:duration-150 starting:translate-y-1 starting:opacity-0 sm:right-5"
    >
      <div role="status" className="flex items-start gap-2.5">
        <HardDriveIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
        <div className="min-w-0 flex-1 text-sm">
          <strong className="font-semibold wrap-anywhere">
            {ko ? `${label} 디스크 공간이 부족해요` : `${label} is low on disk space`}
          </strong>
          <p className="mt-1 text-muted-foreground wrap-anywhere tabular-nums">
            {path ? `${path} · ` : null}
            {ko ? `${total} 중 ${free} 남았어요.` : `${free} of ${total} left.`}
          </p>
        </div>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <Button size="sm" variant="ghost-muted" onClick={onClose}>
          {ko ? "닫기" : "Close"}
        </Button>
        {canManageStorage ? (
          <Button
            size="sm"
            onClick={() => {
              onClose();
              void navigate({ to: "/settings/storage", search: { machine: environmentId } });
            }}
          >
            {ko ? "저장소 관리" : "Storage"}
          </Button>
        ) : null}
      </div>
    </aside>
  );
}
