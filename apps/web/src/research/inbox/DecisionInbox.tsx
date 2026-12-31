import type {
  ProjectId,
  ResearchEvidenceRef,
  ResearchInboxState,
  ResearchLockedDecision,
  ThreadId,
} from "@ntpo/contracts";
import { useRef, useState } from "react";

import { PlusIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { CollapsibleRegion } from "~/components/ui/collapsible";
import { Tabs, TabsList, TabsPanel, TabsTab } from "~/components/ui/tabs";

import { compassKey } from "../compass/ResearchCompass";
import { useRefreshResearch, useResearchCan, useResearchResource } from "../context";
import { useResearchText } from "../i18n";
import { ResearchFailureNotice } from "../ui";
import { CardComposer } from "./CardComposer";
import { DecisionCardView } from "./DecisionCardView";
import { INBOX_TABS, inboxKey, sortInbox } from "./inboxLogic";

function InboxTab(props: {
  readonly projectId: ProjectId;
  readonly tab: ResearchInboxState;
  readonly decisions: ReadonlyArray<ResearchLockedDecision>;
  readonly onChanged: () => Promise<unknown>;
  readonly onEvidence?: (ref: ResearchEvidenceRef) => void;
}) {
  const text = useResearchText();
  const { projectId, tab } = props;
  const listRef = useRef<HTMLDivElement>(null);
  const inbox = useResearchResource(inboxKey(projectId, tab), (calls) =>
    calls.inboxList({ projectId, states: [tab] }),
  );
  const cards = inbox.value === null ? [] : sortInbox(inbox.value.cards, tab);
  const empty = { active: text.emptyActive, hold: text.emptyHold, read: text.emptyRead }[tab];
  const labelFor = (decisionId: string | null) =>
    props.decisions.find((decision) => decision.id === decisionId)?.choice.label ?? null;
  return (
    <div
      ref={listRef}
      tabIndex={-1}
      aria-label={text.inboxTitle}
      className="flex flex-col gap-2 outline-none"
      data-inbox-tab={tab}
    >
      <ResearchFailureNotice failure={inbox.failure} onRetry={() => void inbox.refresh()} />
      {inbox.value === null && inbox.failure === null ? (
        <p className="text-reading text-muted-foreground">{text.loading}</p>
      ) : null}
      {inbox.value !== null && cards.length === 0 ? (
        <p className="py-6 text-center text-reading text-muted-foreground">{empty}</p>
      ) : null}
      {cards.map((card) => (
        <DecisionCardView
          key={card.id}
          card={card}
          lockedLabel={labelFor(card.lockedDecisionId)}
          onChanged={props.onChanged}
          onLeave={() => listRef.current?.focus()}
          {...(props.onEvidence === undefined ? {} : { onEvidence: props.onEvidence })}
        />
      ))}
    </div>
  );
}

export function DecisionInbox(props: {
  readonly projectId: ProjectId;
  readonly threadId?: ThreadId;
  readonly onEvidence?: (ref: ResearchEvidenceRef) => void;
}) {
  const text = useResearchText();
  const { projectId } = props;
  const refresh = useRefreshResearch();
  const canCreate = useResearchCan("cardCreate");
  const compass = useResearchResource(compassKey(projectId), (calls) =>
    calls.compassGet({ projectId }),
  );
  const [tab, setTab] = useState<ResearchInboxState>("active");
  const [composing, setComposing] = useState(false);
  const decisions = compass.value?.lockedDecisions ?? [];
  const changed = () =>
    Promise.all([
      refresh(inboxKey(projectId)),
      refresh(compassKey(projectId)),
      refresh(`direction:${projectId}`),
    ]);
  const label = { active: text.tabActive, hold: text.tabHold, read: text.tabRead };
  return (
    <section aria-label={text.inboxTitle} className="flex min-w-0 flex-col gap-2">
      <Tabs
        value={tab}
        onValueChange={(value) => {
          if (value === "active" || value === "hold" || value === "read") setTab(value);
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <TabsList>
            {INBOX_TABS.map((value) => (
              <TabsTab key={value} value={value}>
                {label[value]}
              </TabsTab>
            ))}
          </TabsList>
          <span className="flex-1" />
          <Button
            size="xs"
            variant={composing ? "secondary" : "ghost"}
            aria-expanded={composing}
            aria-disabled={!canCreate}
            onClick={() => {
              if (canCreate) setComposing(!composing);
            }}
          >
            <PlusIcon />
            {text.newCard}
          </Button>
        </div>
        <CollapsibleRegion open={composing}>
          <div className="mt-2">
            <CardComposer
              projectId={projectId}
              {...(props.threadId === undefined ? {} : { threadId: props.threadId })}
              onCreated={async () => {
                setComposing(false);
                setTab("active");
                await changed();
              }}
            />
          </div>
        </CollapsibleRegion>
        <p className="mt-1 text-2xs text-muted-foreground">{text.keyboardHint}</p>
        {INBOX_TABS.map((value) => (
          <TabsPanel key={value} value={value} className="mt-2">
            {tab === value ? (
              <InboxTab
                projectId={projectId}
                tab={value}
                decisions={decisions}
                onChanged={changed}
                {...(props.onEvidence === undefined ? {} : { onEvidence: props.onEvidence })}
              />
            ) : null}
          </TabsPanel>
        ))}
      </Tabs>
    </section>
  );
}
