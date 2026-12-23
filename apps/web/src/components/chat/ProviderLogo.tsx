import { cn } from "~/lib/utils";
import { providerLogoStyle } from "./providerLogos";

/** A brand's own mark, decorative beside its name. Renders nothing for a brand without one. */
export function ProviderLogo({
  driver,
  className,
}: {
  readonly driver: string;
  readonly className?: string | undefined;
}) {
  const style = providerLogoStyle(driver);
  return style ? (
    <span
      aria-hidden
      data-provider-logo={driver}
      className={cn(
        "block size-5 shrink-0 text-foreground",
        !style.mask &&
          "bg-(image:--logo-light) bg-contain bg-center bg-no-repeat dark:bg-(image:--logo-dark)",
        className,
      )}
      style={style}
    />
  ) : null;
}
