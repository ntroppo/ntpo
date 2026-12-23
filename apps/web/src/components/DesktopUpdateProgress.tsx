import { useGT } from "gt-react";
import { desktopDownloadPercent } from "./desktopUpdate.logic";

export function DesktopUpdateProgress({ value }: { value: number | null }) {
  const gt = useGT();
  const percent = desktopDownloadPercent(value);
  return (
    <span
      role="progressbar"
      aria-label={gt("Downloading update")}
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      className="block h-1 w-full overflow-hidden rounded-full bg-foreground/15"
    >
      {percent === undefined ? (
        <span className="mx-auto block h-full w-1/3 rounded-full bg-foreground/60 motion-safe:animate-pulse" />
      ) : (
        <span
          className="block h-full rounded-full bg-foreground/85 motion-safe:transition-[width] motion-safe:duration-200 motion-safe:ease-out"
          style={{ width: percent + "%" }}
        />
      )}
    </span>
  );
}
