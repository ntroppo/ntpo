import {
  botNotesFailure,
  changeNoteDraft,
  forgetNoteDraft,
  NTPO_BOT_NOTES_COPY,
  NTPO_BOT_NOTES_SHARED_COPY,
  NTPO_BOT_NOTES_TRUNCATED_COPY,
  type NtpoBotNoteHeldBack,
  ntpoBotNoteHeldBackCopy,
  ntpoBotNotesHeldBack,
  ntpoBotNoteSourceLabel,
  ntpoBotNotesView,
  noteDateLabel,
} from "@ntpo/client-runtime/ntpoBot";
import type { BotId, ChannelBotNote, ChannelBotNoteScope, EnvironmentId } from "@ntpo/contracts";
import { BotPanelRead } from "./BotPanelRead";
import { useGT } from "gt-react";
import { useId, useState, type Dispatch, type SetStateAction } from "react";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { channelEnvironment } from "~/state/channels";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useServerConfigs } from "~/state/entities";
import { useEnvironmentQuery } from "~/state/query";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import { useNtpoBotMember, useNtpoBotName } from "./ntpoBotMemberContext";
import { NtpoBotPanelEmpty } from "./NtpoBotPanelEmpty";
import { HoldsNavigation } from "~/lib/navigationHolds";

export type NoteWordings = [
  ReadonlyMap<string, string>,
  Dispatch<SetStateAction<ReadonlyMap<string, string>>>,
];

interface MemoryProps {
  readonly environmentId: EnvironmentId;
  readonly onDraft?: ((text: string) => boolean) | undefined;
  readonly refreshKey?: string | null | undefined;
  readonly wordings?: NoteWordings | undefined;
}

export function NtpoBotMemory(props: MemoryProps) {
  const localWordings = useState<ReadonlyMap<string, string>>(() => new Map());
  const wordings = props.wordings ?? localWordings;
  const member = useNtpoBotMember();
  const capabilities = useServerConfigs().get(props.environmentId)?.environment.capabilities;
  const scoped = capabilities?.ntpoBotPrivateNotes === true;
  return (
    <div className="space-y-4">
      {scoped ? (
        <>
          {member === null ? null : (
            <NotesSection
              key={member.botId}
              {...props}
              wordings={wordings}
              supported
              title="This bot"
              botId={member.botId}
            />
          )}
          <NotesSection {...props} wordings={wordings} supported title="All bots" shared />
        </>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">{NTPO_BOT_NOTES_COPY}</p>
          {member === null ? null : (
            <p className="text-xs text-muted-foreground">{NTPO_BOT_NOTES_SHARED_COPY}</p>
          )}
          <NotesSection
            {...props}
            wordings={wordings}
            supported={capabilities?.ntpoBotNotes === true}
          />
        </>
      )}
    </div>
  );
}

function NotesSection({
  environmentId,
  onDraft,
  refreshKey = null,
  supported,
  title,
  botId,
  shared = false,
  wordings,
}: MemoryProps & {
  readonly wordings: NoteWordings;
  readonly supported: boolean;
  readonly title?: string;
  readonly botId?: BotId;
  readonly shared?: boolean;
}) {
  const botName = useNtpoBotName();
  const member = useNtpoBotMember();
  const notes = useEnvironmentQuery(
    supported
      ? channelEnvironment.listBotNotes({
          environmentId,
          input: botId === undefined ? {} : { botId },
        })
      : null,
  );
  const gt = useGT();
  const refresh = notes.refresh;
  const identity = JSON.stringify([environmentId, member?.botId ?? null, botId ?? null, shared]);
  const visit = supported ? JSON.stringify([identity, refreshKey]) : null;
  const discardObsoleteWordings = (snapshot: NonNullable<typeof notes.data>) => {
    if (wordings[0].size === 0) return;
    const current = new Set(
      ntpoBotNotesView({ notes: snapshot.notes, truncated: snapshot.truncated }).current.map(
        (note) => JSON.stringify([identity, snapshot.revision, note.index, note.text]),
      ),
    );
    wordings[1]((previous) => {
      const next = new Map(previous);
      for (const key of previous.keys()) {
        const [keyIdentity] = JSON.parse(key) as [string];
        if (keyIdentity === identity && !current.has(key)) next.delete(key);
      }
      return next.size === previous.size ? previous : next;
    });
  };
  const failure = notes.failure === null ? null : botNotesFailure(notes.failure, botName);
  return (
    <BotPanelRead visit={visit} query={notes} onSnapshot={discardObsoleteWordings}>
      <div className="space-y-3">
        {title === undefined ? null : <h3 className="text-sm font-medium">{title}</h3>}
        {!supported ? (
          <p>{gt("Notes need a newer ntpo server.")}</p>
        ) : failure !== null ? (
          <div className="space-y-2">
            <p>{failure.message}</p>
            {failure.retry && (
              <Button size="xs" variant="outline" onClick={refresh}>
                Try again
              </Button>
            )}
          </div>
        ) : notes.data === null ? (
          <p className="text-muted-foreground">Loading notes…</p>
        ) : (
          <NoteList
            wordings={wordings}
            identity={identity}
            revision={notes.data.revision}
            notes={notes.data.notes}
            truncated={notes.data.truncated}
            onDraft={notes.isPending ? undefined : onDraft}
            scope={shared ? "shared" : botId === undefined ? undefined : "private"}
          />
        )}
      </div>
    </BotPanelRead>
  );
}

function NoteList({
  wordings,
  identity,
  revision,
  notes,
  truncated,
  onDraft,
  scope,
}: {
  wordings: NoteWordings;
  identity: string;
  revision: string | null;
  notes: ReadonlyArray<ChannelBotNote>;
  truncated: boolean;
  scope: ChannelBotNoteScope | undefined;
  onDraft: ((text: string) => boolean) | undefined;
}) {
  const botName = useNtpoBotName();
  const view = ntpoBotNotesView({ notes, truncated });
  const heldBack = ntpoBotNotesHeldBack({ notes, truncated });

  const now = Date.parse(`${useNowMinute()}:00Z`);
  return (
    <>
      {truncated && (
        <p className="text-xs text-muted-foreground">{NTPO_BOT_NOTES_TRUNCATED_COPY}</p>
      )}
      {view.empty === "none" ? (
        <NtpoBotPanelEmpty
          title="No notes yet"
          next={
            scope === "shared"
              ? "Ask to “remember for all bots” to save a shared note."
              : `Ask ${botName} to remember a standing rule.`
          }
        />
      ) : view.empty === "none_in_window" ? (
        <p>No complete note fits in the newest 64 KB of memory.md.</p>
      ) : view.empty === "no_current" ? (
        <p>No current notes.</p>
      ) : (
        <ul className="space-y-3">
          {view.current.map((note) => (
            <NoteRow
              key={JSON.stringify([identity, revision, note.index, note.text])}
              wordingKey={JSON.stringify([identity, revision, note.index, note.text])}
              wordings={wordings}
              note={note}
              heldBack={heldBack.get(note.index)}
              source={ntpoBotNoteSourceLabel(note.source, { now })}
              onDraft={onDraft}
              scope={scope}
            />
          ))}
        </ul>
      )}
      {view.replaced.length > 0 && (
        <>
          <h3 className="text-xs font-medium">Replaced notes ({view.replaced.length})</h3>{" "}
          <ul aria-label="Replaced notes" className="space-y-3 text-muted-foreground">
            {view.replaced.map((note) => {
              const replacing = view.replacingText(note);
              const source = ntpoBotNoteSourceLabel(note.source, { now });
              return (
                <li
                  key={`${revision}:${note.index}`}
                  className="space-y-1 border-b border-border pb-3"
                >
                  <p className="text-xs">{noteDateLabel(note)}</p>
                  {source !== null && <p className="text-xs">{source}</p>}
                  <p className="whitespace-pre-wrap">{note.text}</p>
                  <p className="text-xs">
                    {replacing === null
                      ? "Replaced by a later note"
                      : `Replaced by: “${replacing}”`}
                  </p>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </>
  );
}

function NoteRow({
  wordingKey,
  wordings,
  note,
  heldBack,
  source,
  onDraft,
  scope,
}: {
  wordingKey: string;
  wordings: NoteWordings;
  scope: ChannelBotNoteScope | undefined;
  note: ChannelBotNote;

  heldBack: NtpoBotNoteHeldBack | undefined;
  source: string | null;
  onDraft: ((text: string) => boolean) | undefined;
}) {
  const wording = wordings[0].get(wordingKey) ?? null;
  const setWording = (value: string | null) =>
    wordings[1]((previous) => {
      const next = new Map(previous);
      if (value === null) next.delete(wordingKey);
      else next.set(wordingKey, value);
      return next;
    });
  const [forgetting, setForgetting] = useState(false);
  const textId = useId();
  const draft = wording === null ? null : changeNoteDraft(note, wording, scope);
  return (
    <li className="space-y-1 border-b border-border pb-3" aria-describedby={textId}>
      <p className="text-xs text-muted-foreground">{noteDateLabel(note)}</p>
      {source !== null && <p className="text-xs text-muted-foreground">{source}</p>}
      <p id={textId} className="whitespace-pre-wrap">
        {note.text}
      </p>
      {note.replaces !== undefined && (
        <p className="text-xs text-muted-foreground">Replaces: “{note.replaces}”</p>
      )}
      {wording === null && forgetting && heldBack !== undefined ? (
        <HeldBackNotice
          reason={heldBack}
          text={note.text}
          copy={note.text}
          copyTarget="note"
          onDiscard={() => setForgetting(false)}
        />
      ) : wording === null ? (
        <div className="flex gap-1">
          <Button
            size="xs"
            variant="ghost"
            disabled={onDraft === undefined}
            onClick={() => setWording(note.text)}
          >
            Ask to change
          </Button>
          <Button
            size="xs"
            variant="ghost"
            disabled={onDraft === undefined}
            onClick={() =>
              heldBack === undefined ? onDraft?.(forgetNoteDraft(note, scope)) : setForgetting(true)
            }
          >
            Ask to forget
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <HoldsNavigation />
          <Textarea
            size="sm"
            aria-label="New wording"
            value={wording}
            onChange={(event) => setWording(event.currentTarget.value)}
          />
          {heldBack !== undefined ? (
            <HeldBackNotice
              reason={heldBack}
              text={note.text}
              copy={wording}
              copyTarget="new wording"
              onDiscard={() => setWording(null)}
            />
          ) : (
            <div className="flex gap-1">
              <Button
                size="xs"
                disabled={draft === null || onDraft === undefined}
                onClick={() => {
                  if (draft !== null && onDraft?.(draft)) setWording(null);
                }}
              >
                Fill message
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setWording(null)}>
                Cancel
              </Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function HeldBackNotice({
  reason,
  text,
  copy,
  copyTarget,
  onDiscard,
}: {
  reason: NtpoBotNoteHeldBack;
  text: string;
  copy: string;
  copyTarget: string;
  onDiscard: () => void;
}) {
  const botName = useNtpoBotName();
  const { copyToClipboard, isCopied } = useCopyToClipboard({ target: copyTarget });
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">
        {ntpoBotNoteHeldBackCopy(reason, text, botName)}
      </p>
      <div className="flex gap-1">
        <Button size="xs" variant="ghost" onClick={() => copyToClipboard(copy)}>
          {isCopied ? "Copied" : `Copy ${copyTarget}`}
        </Button>
        <Button size="xs" variant="ghost" onClick={onDiscard}>
          Discard
        </Button>
      </div>
    </div>
  );
}
