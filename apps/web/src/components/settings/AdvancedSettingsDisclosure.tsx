import { useGT } from "gt-react";
import { type ReactNode } from "react";

export function AdvancedSettingsDisclosure({
  children,
}: {
  readonly targetIds: ReadonlyArray<string>;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  return (
    <div className="hidden has-[section]:block">
      <h2 className="px-3 text-sm font-medium text-muted-foreground sm:px-4">
        {gt("Advanced settings")}
      </h2>
      <div className="flex flex-col gap-4 pt-4">{children}</div>
    </div>
  );
}
