import { TerminalIcon } from "~/components/solar";
import { useResearchLocale } from "~/research/i18n";
import { useDeviceTerminalTabs } from "../fleet/deviceTerminalTabs";
import { Button } from "../ui/button";

/** Opens a plain shell on the machine over SSH; nothing where this client cannot open one. */
export function OpenServerTerminalButton({
  sshAlias,
  label,
}: {
  readonly sshAlias: string | null;
  readonly label: string;
}) {
  const ko = useResearchLocale() === "ko";
  const terminals = useDeviceTerminalTabs();
  if (sshAlias === null || terminals === null || !window.desktopBridge?.openDeviceTerminal) {
    return null;
  }
  return (
    <Button
      size="xs"
      variant="outline"
      onClick={() =>
        terminals.open({
          target: { alias: sshAlias, mode: "shell" },
          title: `${label} · ${ko ? "터미널" : "Terminal"}`,
        })
      }
    >
      <TerminalIcon aria-hidden className="size-3" />
      {ko ? "터미널 열기" : "Open terminal"}
    </Button>
  );
}
