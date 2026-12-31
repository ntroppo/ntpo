import { useAtomValue } from "@effect/atom-react";
import {
  SshHostAlias,
  SshHostProbeError,
  type SshHostProbeResult,
  type SshPreflightStep,
} from "@ntpo/contracts";
import { squashAtomCommandFailure } from "@ntpo/client-runtime/state/runtime";
import { parseSshDestination } from "@ntpo/shared/sshDestination";
import * as Schema from "effect/Schema";
import { useState, type FormEvent } from "react";
import { desktopOwnsSshHostConfig } from "~/connection/platform";
import { usePrimaryEnvironment } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { useDeviceTasks } from "../fleet/deviceTasks";
import { SetupCommand } from "../settings/SshPreflightChecklist";
import { useSshPreflightMessages } from "../settings/sshPreflightMessages";
import { Button } from "../ui/button";
import { DialogFooter, DialogHeader, DialogPanel, DialogTitle } from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

const isAlias = Schema.is(SshHostAlias);
const isProbeError = Schema.is(SshHostProbeError);

/** Null when this window's server keeps another computer's SSH config, or may not write it. */
export function useServerForNewHosts() {
  const primary = usePrimaryEnvironment();
  const allowed = useAtomValue(
    serverEnvironment.trustSshHost.permissionAtom(primary?.environmentId ?? null),
  );
  const url =
    primary?.entry.target._tag === "PrimaryConnectionTarget"
      ? primary.entry.target.httpBaseUrl
      : null;
  return primary && allowed && desktopOwnsSshHostConfig(window.desktopBridge, url)
    ? primary.environmentId
    : null;
}

function probeErrorText(error: unknown, port: number | null, ko: boolean) {
  if (!isProbeError(error))
    return ko
      ? "서버를 확인하지 못했어요. 다시 시도해 주세요."
      : "Could not check the server. Try again.";
  switch (error.reason) {
    case "unreachable":
      return ko
        ? "서버에 닿지 않아요. 주소와 네트워크를 확인해 주세요."
        : "Cannot reach the server. Check the address and network.";
    case "connection_refused":
      return ko
        ? `서버가 ${port ?? 22}번 포트 연결을 거절했어요. 포트를 확인해 주세요.`
        : `The server refused port ${port ?? 22}. Check the port.`;
    case "alias_conflict":
      return ko
        ? "이미 쓰는 이름이에요. 다른 이름을 써 주세요."
        : "That name is already in use. Choose another.";
    case "invalid_request":
    case "operation_failed":
      return error.message;
  }
}

const EMPTY = { name: "", address: "", user: "", port: "", key: "" };

export function AddServerForm({
  environmentId,
  configured,
  ko,
  onAdded,
  back,
  close,
}: {
  readonly environmentId: NonNullable<ReturnType<typeof useServerForNewHosts>>;
  /** Names already in the SSH config. */
  readonly configured: readonly string[];
  readonly ko: boolean;
  readonly onAdded: (alias: string) => void;
  readonly back: () => void;
  readonly close: () => void;
}) {
  const probe = useAtomCommand(serverEnvironment.probeSshHost, { reportFailure: false });
  const trust = useAtomCommand(serverEnvironment.trustSshHost, { reportFailure: false });
  const preflight = useAtomCommand(serverEnvironment.preflightSshHost, { reportFailure: false });
  const reportText = useSshPreflightMessages();
  const { refresh } = useDeviceTasks();
  const [fields, setFields] = useState(EMPTY);
  const [review, setReview] = useState<SshHostProbeResult | null>(null);
  const [signIn, setSignIn] = useState<{ alias: string; step: SshPreflightStep } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseSshDestination({
      host: fields.address.trim().replace(/^ssh:\/\/([^/?#]*)\/?$/iu, "$1"),
      user: fields.user,
      port: fields.port,
    });
    if (!parsed.ok) {
      setError(ko ? "주소, 사용자 이름, 포트를 확인해 주세요." : parsed.message);
      return;
    }
    const { hostname, user, port } = parsed.destination;
    const name = fields.name.trim() || (isAlias(hostname) ? hostname : "");
    if (name && !isAlias(name)) {
      setError(
        ko
          ? "이름은 영문, 숫자, . _ - 만 쓸 수 있어요."
          : "Use only letters, numbers, . _ and - in the name.",
      );
      return;
    }
    const taken = new Set(configured.map((alias) => alias.toLowerCase()));
    if (taken.has(name.toLowerCase()) || taken.has(hostname.toLowerCase())) {
      setError(
        ko
          ? "이미 SSH 설정에 있는 기기예요. 목록에서 골라 주세요."
          : "This device is already in your SSH config. Pick it from the list.",
      );
      return;
    }
    const key = fields.key.trim();
    setError(null);
    setBusy(true);
    const result = await probe({
      environmentId,
      input: {
        address: hostname,
        ...(user === null ? {} : { user }),
        ...(port === null ? {} : { port }),
        ...(name ? { alias: name } : {}),
        ...(key ? { identityFile: key } : {}),
      },
    });
    setBusy(false);
    if (result._tag === "Success") setReview(result.value);
    else setError(probeErrorText(squashAtomCommandFailure(result), port, ko));
  };

  const checkSignIn = async (alias: string) => {
    setBusy(true);
    const result = await preflight({ environmentId, input: { host: alias } });
    setBusy(false);
    const step =
      result._tag === "Success"
        ? result.value.steps.find((item) => item.id === "key_auth" && item.state === "failed")
        : undefined;
    if (step) {
      setSignIn({ alias, step });
      return;
    }
    void refresh(alias);
    close();
  };

  const add = async () => {
    if (!review) return;
    setError(null);
    setBusy(true);
    const result = await trust({
      environmentId,
      input: { probeId: review.probeId, accepted: true },
    });
    setBusy(false);
    if (result._tag === "Failure" || result.value.kind !== "ok") {
      setReview(null);
      const reason =
        result._tag === "Success" && result.value.kind === "error"
          ? ` (${result.value.message})`
          : "";
      setError(
        ko
          ? `서버를 추가하지 못했어요. 다시 확인해 주세요.${reason}`
          : `Could not add the server. Check it again.${reason}`,
      );
      return;
    }
    onAdded(review.host);
    await checkSignIn(review.host);
  };

  const problem = error ? (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  ) : null;

  if (signIn)
    return (
      <>
        <DialogHeader>
          <DialogTitle>{ko ? "SSH 키를 등록해 주세요" : "Set up your SSH key"}</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div className="space-y-3 text-sm">
            <p>
              {ko
                ? `${signIn.alias} 서버를 추가했지만 키로 로그인하지 못했어요.`
                : `${signIn.alias} was added, but key sign-in failed.`}
            </p>
            {signIn.step.fix ? <p>{reportText(signIn.step.fix.instruction)}</p> : null}
            {signIn.step.fix?.command ? <SetupCommand command={signIn.step.fix.command} /> : null}
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button variant="ghost-muted" onClick={close}>
            {ko ? "나중에" : "Later"}
          </Button>
          <Button disabled={busy} onClick={() => void checkSignIn(signIn.alias)}>
            {busy ? (ko ? "확인 중…" : "Checking…") : ko ? "다시 확인" : "Check again"}
          </Button>
        </DialogFooter>
      </>
    );

  if (review)
    return (
      <>
        <DialogHeader>
          <DialogTitle>{ko ? "이 서버가 맞나요?" : "Is this the right server?"}</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div className="space-y-3 text-sm">
            <p>
              {ko
                ? `${review.host}의 키 지문이에요. 서버 관리자가 알려 준 값이 있으면 비교해 주세요.`
                : `This is the key fingerprint of ${review.host}. Compare it with the one your server admin gave you, if any.`}
            </p>
            <code className="block select-all break-all rounded-md bg-muted p-3 font-mono text-xs">
              {review.human.fingerprint}
            </code>
            {review.includeRequired ? (
              <p className="text-muted-foreground">
                {ko
                  ? "추가하면 ~/.ssh/config에 Include 한 줄이 들어가요."
                  : "Adding it puts one Include line in ~/.ssh/config."}
              </p>
            ) : null}
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button
            variant="ghost-muted"
            disabled={busy}
            onClick={() => {
              void trust({ environmentId, input: { probeId: review.probeId, accepted: false } });
              setReview(null);
            }}
          >
            {ko ? "뒤로" : "Back"}
          </Button>
          <Button disabled={busy} onClick={() => void add()}>
            {busy ? (ko ? "추가하는 중…" : "Adding…") : ko ? "서버 추가" : "Add server"}
          </Button>
        </DialogFooter>
      </>
    );

  const field = (id: keyof typeof EMPTY, label: string, placeholder: string, focus = false) => (
    <div className="space-y-1.5">
      <Label htmlFor={"new-server-" + id}>{label}</Label>
      <Input
        id={"new-server-" + id}
        autoFocus={focus}
        autoComplete="off"
        spellCheck={false}
        inputMode={id === "port" ? "numeric" : undefined}
        disabled={busy}
        placeholder={placeholder}
        value={fields[id]}
        onChange={(event) => {
          const { value } = event.target;
          setFields((current) => ({ ...current, [id]: value }));
        }}
      />
    </div>
  );
  return (
    <form className="contents" onSubmit={(event) => void check(event)}>
      <DialogHeader>
        <DialogTitle>{ko ? "새 서버 추가" : "Add a new server"}</DialogTitle>
      </DialogHeader>
      <DialogPanel>
        <div className="space-y-4">
          {field("address", ko ? "주소" : "Address", "deploy@server.example.com", true)}
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
            {field("user", ko ? "사용자 이름" : "Username", "ubuntu")}
            {field("port", ko ? "포트" : "Port", "22")}
          </div>
          {field("name", ko ? "이름 (선택)" : "Name (optional)", "my-server")}
          {field(
            "key",
            ko ? "개인 키 파일 (선택)" : "Private key file (optional)",
            "~/.ssh/id_ed25519",
          )}
          {problem}
        </div>
      </DialogPanel>
      <DialogFooter>
        <Button type="button" variant="ghost-muted" disabled={busy} onClick={back}>
          {ko ? "뒤로" : "Back"}
        </Button>
        <Button type="submit" disabled={busy || !fields.address.trim()}>
          {busy ? (ko ? "확인 중…" : "Checking…") : ko ? "서버 확인" : "Check server"}
        </Button>
      </DialogFooter>
    </form>
  );
}
