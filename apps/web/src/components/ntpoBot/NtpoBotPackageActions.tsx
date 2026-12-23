import { useGT } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { botManageFailure } from "@ntpo/client-runtime/ntpoBot";
import { squashAtomCommandFailure } from "@ntpo/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  botPackageFileName,
  type BotPackageExportResult,
  type BotProfile,
  type EnvironmentId,
} from "@ntpo/contracts";
import { Atom } from "effect/reactivity";
import { useEffect, useRef, useState } from "react";
import { channelEnvironment } from "~/state/channels";
import { useEnvironment } from "~/state/environments";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { UploadIcon } from "../solar";
import { SidebarMenuButton } from "../ui/sidebar";
import { NtpoBotPackageExportDialog, NtpoBotPackageImportDialog } from "./NtpoBotPackageDialog";

const NO_PERMISSION = Atom.make(false);
type Action = "exportBotPackage" | "reviewBotPackage" | "importBotPackage";

function usePackagePermission(environmentId: EnvironmentId, action: Action) {
  const environment = useEnvironment(environmentId);
  const supported = environment?.serverConfig?.environment.capabilities.ntpoBotPackages === true;
  return useAtomValue(
    supported ? channelEnvironment[action].permissionAtom(environmentId) : NO_PERMISSION,
  );
}

export function NtpoBotPackageImportButton({
  environmentId,
}: {
  readonly environmentId: EnvironmentId;
}) {
  const gt = useGT();
  const canReview = usePackagePermission(environmentId, "reviewBotPackage");
  const canImport = usePackagePermission(environmentId, "importBotPackage");
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const [open, setOpen] = useState(false);
  return canReview && canImport && canOperate ? (
    <>
      <SidebarMenuButton size="sm" type="button" onClick={() => setOpen(true)}>
        <UploadIcon aria-hidden />
        <span>{gt("Import bot package")}</span>
      </SidebarMenuButton>
      {open && <ImportPackage environmentId={environmentId} close={() => setOpen(false)} />}
    </>
  ) : null;
}

function ImportPackage({
  environmentId,
  close,
}: {
  readonly environmentId: EnvironmentId;
  readonly close: () => void;
}) {
  const review = useAtomCommand(channelEnvironment.reviewBotPackage, { reportFailure: false });
  const confirm = useAtomCommand(channelEnvironment.importBotPackage, { reportFailure: false });
  return (
    <NtpoBotPackageImportDialog
      close={close}
      review={async (text) => {
        const result = await review({ environmentId, input: { text } });
        return result._tag === "Success"
          ? result.value
          : botManageFailure(squashAtomCommandFailure(result));
      }}
      confirm={async (input) => {
        const result = await confirm({ environmentId, input });
        return result._tag === "Success"
          ? undefined
          : botManageFailure(squashAtomCommandFailure(result));
      }}
    />
  );
}

export function useNtpoBotPackageExport(environmentId: EnvironmentId) {
  const allowed = usePackagePermission(environmentId, "exportBotPackage");
  const [bot, setBot] = useState<BotProfile | null>(null);
  return {
    open: allowed ? setBot : undefined,
    dialog:
      allowed && bot?.environmentId === environmentId ? (
        <ExportPackage key={bot.botId} bot={bot} close={() => setBot(null)} />
      ) : null,
  };
}

function ExportPackage({ bot, close }: { readonly bot: BotProfile; readonly close: () => void }) {
  const send = useAtomCommand(channelEnvironment.exportBotPackage, { reportFailure: false });
  const [result, setResult] = useState<BotPackageExportResult | string | null>(null);
  const started = useRef(false);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Fetch the preview once when its dialog mounts.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void send({ environmentId: bot.environmentId, input: { botId: bot.botId } }).then((response) =>
      setResult(
        response._tag === "Success"
          ? response.value
          : botManageFailure(squashAtomCommandFailure(response)),
      ),
    );
  }, [bot.botId, bot.environmentId, send]);
  return (
    <NtpoBotPackageExportDialog
      name={bot.name}
      result={result}
      close={close}
      save={(contents) => {
        const url = URL.createObjectURL(new Blob([contents], { type: "application/json" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = botPackageFileName(bot.name);
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 0);
      }}
    />
  );
}
