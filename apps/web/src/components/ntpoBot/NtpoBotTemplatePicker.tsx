import { useAtomValue } from "@effect/atom-react";
import { botManageFailure, offerBotTemplateDraft } from "@ntpo/client-runtime/ntpoBot";
import { squashAtomCommandFailure } from "@ntpo/client-runtime/state/runtime";
import type { BotProfile, EnvironmentId, ProjectId } from "@ntpo/contracts";
import { NTPO_BOT_TEMPLATES } from "@ntpo/shared/ntpoBotNames";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useResearchLocale } from "~/research/i18n";
import { useEnvironment } from "~/state/environments";
import { useBotLocation } from "./useBotLocation";
import { randomUUID } from "~/lib/utils";
import { channelEnvironment } from "~/state/channels";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  Dialog,
  DialogPopup,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogTitle,
} from "../ui/dialog";
import { openNewBotChat } from "./ntpoBotNewBotOpen";

import { useNtpoBotTemplateSupport } from "./useNtpoBotTemplateSupport";

type Template = (typeof NTPO_BOT_TEMPLATES)[number];

export function NtpoBotTemplatePicker({
  environmentId: initial,
  plain = false,
  onCreated,
  close,
}: {
  environmentId: EnvironmentId;
  plain?: boolean;
  onCreated?: () => void;
  close: () => void;
}) {
  const router = useRouter();
  const ko = useResearchLocale() === "ko";
  const [request, setRequest] = useState<{
    clientRequestId: string;
    projectId: ProjectId | undefined;
  }>();
  const [busy, setBusy] = useState(false);
  const supportsLocation =
    useEnvironment(initial)?.serverConfig?.environment.capabilities.ntpoBotProject === true;
  const [locations] = useState(plain || supportsLocation);
  const { environmentId, ready, resolve, fields } = useBotLocation(
    initial,
    plain,
    locations,
    busy || !!request,
  );
  const templates = useNtpoBotTemplateSupport(environmentId);
  const allowed = plain || templates;
  const mayCreate = useAtomValue(channelEnvironment.createBot.permissionAtom(environmentId));
  const send = useAtomCommand(channelEnvironment.createBot, { reportFailure: false });
  const [template, select] = useState<Template>(NTPO_BOT_TEMPLATES[0]);
  const [name, setName] = useState<string>(plain ? "" : NTPO_BOT_TEMPLATES[0].name);

  const [error, setError] = useState<string>();
  const [created, setCreated] = useState<BotProfile>();

  const open = (bot: BotProfile) => {
    if (!plain) offerBotTemplateDraft(bot, template.firstMessage);
    onCreated?.();
    close();
    openNewBotChat(router, bot);
  };

  const create = async () => {
    if (!ready || !allowed || !mayCreate || busy || !name.trim()) return;
    setBusy(true);
    setError(undefined);
    try {
      const { clientRequestId, projectId } = request ?? {
        clientRequestId: randomUUID(),
        projectId: await resolve(),
      };
      setRequest({ clientRequestId, projectId });
      const result = await send({
        environmentId,
        input: {
          ...(!plain ? { templateId: template.id } : {}),
          ...(projectId ? { defaultProjectId: projectId } : {}),
          clientRequestId,
          name: name.trim(),
          avatar: plain ? null : template.face,
          purpose: plain ? "" : template.purpose,
          defaultModelSelection: null,
        },
      });

      setBusy(false);
      if (result._tag !== "Success") {
        setError(botManageFailure(squashAtomCommandFailure(result)));
        return;
      }
      if (result.value.templateAutomationPending) {
        setCreated(result.value.bot);
        setError("1 routine could not be added");
        return;
      }
      open(result.value.bot);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : ko
            ? "작업 폴더를 확인해 주세요."
            : "Check the working folder.",
      );
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={locations || allowed}
      onOpenChange={(value) => {
        if (!value && !busy) close();
      }}
    >
      <DialogPopup showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>
            {plain ? (ko ? "새 봇" : "New bot") : ko ? "템플릿으로 봇 만들기" : "From a template"}
          </DialogTitle>
          <DialogDescription>
            {plain
              ? ko
                ? "봇이 작업할 컴퓨터와 폴더를 선택해 주세요."
                : "Choose where this bot will work."
              : ko
                ? "봇이 맡을 역할을 선택해 주세요."
                : "Choose a starter for your bot."}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {!plain && (
            <fieldset className="grid grid-cols-2 gap-1.5">
              <legend className="mb-2 text-sm font-medium">Template</legend>
              {NTPO_BOT_TEMPLATES.map((item) => (
                <label
                  key={item.id}
                  className="flex items-center gap-2 rounded-md border border-border p-2 text-sm"
                >
                  <input
                    type="radio"
                    name="ntpo-bot-template"
                    checked={template.id === item.id}
                    disabled={busy || request !== undefined}
                    onChange={() => {
                      select(item);
                      setName(item.name);
                    }}
                  />
                  <span aria-hidden>{item.face}</span>
                  {item.name}
                </label>
              ))}
            </fieldset>
          )}
          <label className="grid gap-1.5 text-sm">
            {ko ? "이름" : "Name"}
            <Input
              placeholder={ko ? "봇 이름" : "Bot name"}
              value={name}
              maxLength={64}
              disabled={busy || request !== undefined}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          {fields}
          {(!mayCreate || !allowed) && (
            <p role="alert" className="text-sm">
              {ko
                ? "이 컴퓨터에서는 봇을 만들 권한이 없어요."
                : "You cannot create this bot on this computer."}
            </p>
          )}
          {!plain && (
            <div className="grid gap-2 text-sm">
              <p>{template.purpose}</p>
              <p>
                <strong>Instructions</strong> {template.instructions}
              </p>
              <p>
                <strong>Paused</strong> · {template.automation.title}
              </p>
              <section>
                <h3 className="font-medium">Automation prompt</h3>
                {template.automation.prompt}
              </section>
              <p>
                <strong>First message draft</strong> {template.firstMessage}
              </p>
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive-foreground">
              {error}
            </p>
          )}
        </DialogPanel>
        <DialogFooter>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => (created ? open(created) : close())}
          >
            {created ? (ko ? "봇 열기" : "Open bot") : ko ? "취소" : "Cancel"}
          </Button>
          <Button
            disabled={!ready || !allowed || !mayCreate || busy || !name.trim()}
            onClick={() => void create()}
          >
            {ko
              ? busy
                ? "만드는 중…"
                : error
                  ? "다시 시도"
                  : "봇 만들기"
              : busy
                ? "Creating…"
                : error
                  ? "Retry"
                  : "Create bot"}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
