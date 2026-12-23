import type { EnvironmentId } from "@ntpo/contracts";
import { useResearchLocale } from "~/research/i18n";
import { ServerIcon } from "./solar";
import { ChoiceSelect } from "./ui/choice-select";

type Computer = { value: EnvironmentId; label: string; disabled?: boolean };
const SSH_VALUE_PREFIX = "ssh:";

export function CreationComputer({
  machines,
  sshHosts = [],
  connectingSshAlias = null,
  value,
  disabled,
  onChange,
  onConnectSsh,
}: {
  machines: readonly Computer[];
  sshHosts?: readonly string[];
  connectingSshAlias?: string | null;
  value: EnvironmentId;
  disabled: boolean;
  onChange: (id: EnvironmentId) => void;
  onConnectSsh?: (alias: string) => void;
}) {
  const ko = useResearchLocale() === "ko";
  const computer = ko ? "컴퓨터" : "Computer";
  const current = machines.find((m) => m.value === value);
  // Keep the removed item selected until the user chooses a replacement.
  const options = current
    ? machines
    : [{ value, label: ko ? "연결 끊김" : "Disconnected", disabled: true }, ...machines];
  const machineChoices: Array<{ value: string; label: string; disabled?: boolean }> = options.map(
    (m) =>
      options.some((other) => other !== m && other.label === m.label)
        ? { ...m, label: m.label + " · " + m.value.slice(0, 8) }
        : m,
  );
  const sshChoices = onConnectSsh
    ? sshHosts.map((alias) => ({
        value: SSH_VALUE_PREFIX + alias,
        label: ko ? `SSH · ${alias} (연결)` : `SSH · ${alias} (Connect)`,
      }))
    : [];
  const choices = [...machineChoices, ...sshChoices];
  return (
    <div className="grid gap-1.5">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 text-sm">
        <span className="flex items-center gap-2 text-muted-foreground">
          <ServerIcon aria-hidden className="size-4" />
          {computer}
        </span>
        {choices.length === 1 ? (
          <span className="wrap-anywhere text-end font-medium">{choices[0]?.label}</span>
        ) : (
          <ChoiceSelect
            aria-label={computer}
            options={choices}
            value={value}
            onValueChange={(next) => {
              if (next.startsWith(SSH_VALUE_PREFIX)) {
                onConnectSsh?.(next.slice(SSH_VALUE_PREFIX.length));
                return;
              }
              onChange(next as EnvironmentId);
            }}
            disabled={disabled || connectingSshAlias !== null}
          />
        )}
      </div>
      {connectingSshAlias ? (
        <p role="status" className="text-xs text-muted-foreground">
          {ko ? `${connectingSshAlias}에 연결하는 중…` : `Connecting to ${connectingSshAlias}…`}
        </p>
      ) : null}
    </div>
  );
}
