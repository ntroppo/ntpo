import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import {
  RESEARCH_MAX_OPTIONS,
  type ProjectId,
  type ResearchCardKind,
  type ThreadId,
} from "@ntpo/contracts";
import { useState } from "react";

import { PlusIcon, TrashIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Input } from "~/components/ui/input";

import { useResearch, useResearchAction, useResearchCan } from "../context";
import { useResearchText } from "../i18n";
import { ResearchFailureNotice } from "../ui";

interface OptionDraft {
  readonly key: number;
  readonly label: string;
  readonly rationale: string;
  readonly cost: string;
  readonly recommended: boolean;
  readonly details?: boolean;
}

const blankOption = (key: number): OptionDraft => ({
  key,
  label: "",
  rationale: "",
  cost: "",
  recommended: false,
});

export function cardOptionsFromDrafts(drafts: ReadonlyArray<OptionDraft>) {
  const filled = drafts.filter((draft) => draft.label.trim() !== "");
  if (filled.length === 0 || filled.length > RESEARCH_MAX_OPTIONS) return null;
  if (filled.filter((draft) => draft.recommended).length > 1) return null;
  return filled.map((draft, index) => ({
    id: `o${index + 1}`,
    label: draft.label.trim(),
    rationale: draft.rationale.trim(),
    cost: draft.cost.trim(),
    recommended: draft.recommended,
    evidenceRef: null,
  }));
}

export function CardComposer(props: {
  readonly projectId: ProjectId;
  readonly threadId?: ThreadId;
  readonly onCreated: () => Promise<unknown>;
}) {
  const text = useResearchText();
  const { calls } = useResearch();
  const canCreate = useResearchCan("cardCreate");
  const action = useResearchAction();
  const [kind, setKind] = useState<ResearchCardKind>("question");
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState<ReadonlyArray<OptionDraft>>([
    blankOption(1),
    blankOption(2),
  ]);
  const parsed = cardOptionsFromDrafts(options);
  const ready = canCreate && question.trim() !== "" && parsed !== null;
  const update = (key: number, patch: Partial<OptionDraft>) =>
    setOptions(options.map((option) => (option.key === key ? { ...option, ...patch } : option)));

  const create = async () => {
    if (!ready || parsed === null || action.pending) return;
    const result = await action.run(() =>
      calls.cardCreate({
        projectId: props.projectId,
        ...(props.threadId === undefined ? {} : { threadId: props.threadId }),
        kind,
        question: question.trim(),
        options: parsed,
      }),
    );
    if (result?.ok) {
      setQuestion("");
      setOptions([blankOption(1), blankOption(2)]);
      await props.onCreated();
    }
  };

  return (
    <form
      className="flex flex-col gap-2 border-t border-border/70 pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        void create();
      }}
    >
      <ToggleGroup
        aria-label={text.cardKind}
        value={[kind]}
        onValueChange={([next]) => {
          if (next === "question" || next === "proposal") setKind(next);
        }}
      >
        <Toggle value="question">{text.cardKindQuestion}</Toggle>
        <Toggle value="proposal">{text.cardKindProposal}</Toggle>
      </ToggleGroup>
      <Input
        aria-label={text.cardQuestion}
        placeholder={text.cardQuestion}
        value={question}
        onChange={(event) => setQuestion(event.target.value)}
      />
      {options.map((option, index) => (
        <fieldset key={option.key} className="flex flex-col gap-1 border-t border-border/70 pt-4">
          <legend className="px-1 text-sm text-muted-foreground">
            {text.optionLabel(index + 1)}
          </legend>
          <Input
            aria-label={text.optionLabel(index + 1)}
            value={option.label}
            onChange={(event) => update(option.key, { label: event.target.value })}
          />
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost-muted"
              size="compact"
              aria-expanded={!!option.details}
              onClick={() => update(option.key, { details: !option.details })}
            >
              {text.optionDetails}
            </Button>
            {option.recommended && !option.details && (
              <span className="text-sm">{text.optionRecommended}</span>
            )}
            <span className="flex-1" />
            {options.length > 1 ? (
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={`${text.removeOption} ${index + 1}`}
                onClick={() => setOptions(options.filter((entry) => entry.key !== option.key))}
              >
                <TrashIcon />
              </Button>
            ) : null}
          </div>
          {option.details && (
            <>
              <div className="grid gap-2">
                <Input
                  aria-label={`${text.optionLabel(index + 1)} ${text.optionCost}`}
                  placeholder={text.optionCost}
                  value={option.cost}
                  onChange={(event) => update(option.key, { cost: event.target.value })}
                />
                <Input
                  aria-label={`${text.optionLabel(index + 1)} ${text.optionRationale}`}
                  placeholder={text.optionRationale}
                  value={option.rationale}
                  onChange={(event) => update(option.key, { rationale: event.target.value })}
                />
              </div>

              <label className="inline-flex items-center gap-1.5 text-sm">
                <Checkbox
                  checked={option.recommended}
                  onCheckedChange={(checked) =>
                    setOptions(
                      options.map((entry) => ({
                        ...entry,
                        recommended: entry.key === option.key ? checked === true : false,
                      })),
                    )
                  }
                />
                {text.optionRecommended}
              </label>
            </>
          )}
        </fieldset>
      ))}
      <ResearchFailureNotice failure={action.failure} />
      <div className="flex items-center gap-2">
        {options.length < RESEARCH_MAX_OPTIONS ? (
          <Button
            size="xs"
            variant="outline"
            onClick={() =>
              setOptions([
                ...options,
                blankOption(Math.max(...options.map((entry) => entry.key)) + 1),
              ])
            }
          >
            <PlusIcon />
            {text.addOption}
          </Button>
        ) : null}
        <span className="flex-1" />
        <Button type="submit" size="xs" aria-disabled={!ready || action.pending}>
          {text.createCard}
        </Button>
      </div>
    </form>
  );
}
