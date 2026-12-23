import { CircleArrowUpIcon, DownloadIcon } from "~/components/solar";

const DOWNLOAD_PROGRESS_RADIUS = 14;
const DOWNLOAD_PROGRESS_CIRCUMFERENCE = 2 * Math.PI * DOWNLOAD_PROGRESS_RADIUS;

export type DesktopUpdateStatusIconState =
  | "available"
  | "downloading"
  | "downloaded"
  | "everything";

function normalizeDesktopUpdateDownloadPercent(percent: number | null): number {
  if (percent === null || !Number.isFinite(percent)) return 0;
  return Math.min(100, Math.max(0, percent));
}

export type DesktopUpdateStatusIconSize = "sm" | "md";

/** The footer pill draws 16px glyphs; the destination rail matches its 20px icons. */
function glyphSize(size: DesktopUpdateStatusIconSize) {
  return size === "md" ? "size-5" : "size-4";
}

function DesktopUpdateAvailableIcon() {
  // Keep the 32px button target around a smaller disk, including in the collapsed rail.
  return (
    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-white text-black/90 shadow-sm ring-1 ring-black/15 group-hover/update:bg-white/90 motion-safe:transition-[background-color,scale] motion-safe:group-active/update:scale-95">
      <DownloadIcon aria-hidden className="size-4" />
    </span>
  );
}

function DesktopUpdateDownloadingIcon({ percent }: { readonly percent: number | null }) {
  const normalizedPercent = normalizeDesktopUpdateDownloadPercent(percent);
  const indeterminate = normalizedPercent === 0;
  const progressOffset =
    DOWNLOAD_PROGRESS_CIRCUMFERENCE * (indeterminate ? 0.7 : 1 - normalizedPercent / 100);

  return (
    <span className="relative grid size-8 place-items-center">
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full -rotate-90"
        viewBox="0 0 32 32"
      >
        <circle
          cx="16"
          cy="16"
          r={DOWNLOAD_PROGRESS_RADIUS}
          fill="none"
          className="stroke-current/22"
          strokeWidth="1.5"
        />
        <circle
          cx="16"
          cy="16"
          r={DOWNLOAD_PROGRESS_RADIUS}
          fill="none"
          stroke="currentColor"
          strokeDasharray={DOWNLOAD_PROGRESS_CIRCUMFERENCE}
          strokeDashoffset={progressOffset}
          strokeLinecap="round"
          strokeWidth="1.5"
          className={
            indeterminate
              ? "origin-center motion-safe:animate-spin"
              : "transition-[stroke-dashoffset] duration-300 ease-out motion-reduce:transition-none"
          }
        />
      </svg>
      <DownloadIcon className="size-4" />
    </span>
  );
}

export function DesktopUpdateStatusIcon({
  downloadPercent,
  size = "sm",
  status,
}: {
  readonly downloadPercent?: number | null;
  readonly size?: DesktopUpdateStatusIconSize;
  readonly status: DesktopUpdateStatusIconState;
}) {
  if (status === "available") return <DesktopUpdateAvailableIcon />;
  if (status === "downloading") {
    return <DesktopUpdateDownloadingIcon percent={downloadPercent ?? null} />;
  }
  return <CircleArrowUpIcon className={glyphSize(size)} />;
}
