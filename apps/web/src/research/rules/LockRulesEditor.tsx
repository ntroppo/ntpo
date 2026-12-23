import { RESEARCH_MAX_RULES } from "@ntpo/contracts";

import { PlusIcon, TrashIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";

import { useResearchText } from "../i18n";
import { emptyRuleDraft, type RuleDraft, type RuleDraftKind } from "./lockRules";

const KINDS: ReadonlyArray<RuleDraftKind> = [
  "statement",
  "protected_path",
  "command_forbid",
  "parameter",
];

export function LockRulesEditor(props: {
  readonly drafts: ReadonlyArray<RuleDraft>;
  readonly onChange: (drafts: ReadonlyArray<RuleDraft>) => void;
  readonly idPrefix: string;
}) {
  const text = useResearchText();
  const kindLabel = (kind: RuleDraftKind) =>
    ({
      statement: text.ruleStatement,
      protected_path: text.ruleProtectedPath,
      command_forbid: text.ruleCommandForbid,
      parameter: text.ruleParameter,
    })[kind];
  const update = (key: number, patch: Partial<RuleDraft>) =>
    props.onChange(
      props.drafts.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)),
    );
  const remove = (key: number) => props.onChange(props.drafts.filter((draft) => draft.key !== key));
  const full = props.drafts.length >= RESEARCH_MAX_RULES;
  return (
    <fieldset className="flex flex-col gap-2 rounded-md border border-border p-2.5">
      <legend className="px-1 text-sm font-medium text-foreground">{text.rulesTitle}</legend>
      <p className="text-reading text-muted-foreground">{text.rulesHint}</p>
      {props.drafts.map((draft, index) => {
        const id = `${props.idPrefix}-rule-${draft.key}`;
        return (
          <div
            key={draft.key}
            data-rule-kind={draft.kind}
            className="flex flex-col gap-1.5 border-t border-border pt-2"
          >
            <div className="flex items-center gap-2">
              <Select
                value={draft.kind}
                onValueChange={(value) => {
                  if (value !== null) update(draft.key, { kind: value as RuleDraftKind });
                }}
              >
                <SelectTrigger size="sm" aria-label={`${text.ruleKind} ${index + 1}`}>
                  <SelectValue>{kindLabel(draft.kind)}</SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {KINDS.map((kind) => (
                    <SelectItem key={kind} value={kind}>
                      {kindLabel(kind)}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
              <span className="flex-1" />
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={`${text.removeRule} ${index + 1}`}
                onClick={() => remove(draft.key)}
              >
                <TrashIcon />
              </Button>
            </div>
            {draft.kind === "statement" && (
              <Input
                aria-label={text.ruleStatement}
                maxLength={500}
                value={draft.text}
                onChange={(event) => update(draft.key, { text: event.target.value })}
              />
            )}
            {draft.kind === "protected_path" ? (
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  size="sm"
                  aria-label={text.ruleGlob}
                  placeholder="data/v2/**"
                  value={draft.glob}
                  onChange={(event) => update(draft.key, { glob: event.target.value })}
                />
                <label htmlFor={`${id}-write`} className="inline-flex items-center gap-1.5 text-sm">
                  <Checkbox
                    id={`${id}-write`}
                    checked={draft.forbidWrite}
                    onCheckedChange={(checked) =>
                      update(draft.key, { forbidWrite: checked === true })
                    }
                  />
                  {text.ruleForbidWrite}
                </label>
                <label
                  htmlFor={`${id}-delete`}
                  className="inline-flex items-center gap-1.5 text-sm"
                >
                  <Checkbox
                    id={`${id}-delete`}
                    checked={draft.forbidDelete}
                    onCheckedChange={(checked) =>
                      update(draft.key, { forbidDelete: checked === true })
                    }
                  />
                  {text.ruleForbidDelete}
                </label>
              </div>
            ) : null}
            {draft.kind === "command_forbid" ? (
              <Input
                size="sm"
                aria-label={text.ruleContains}
                placeholder="rm -rf runs/"
                value={draft.contains}
                onChange={(event) => update(draft.key, { contains: event.target.value })}
              />
            ) : null}
            {draft.kind === "parameter" ? (
              <div className="flex items-center gap-2">
                <Input
                  size="sm"
                  aria-label={text.ruleFlag}
                  placeholder="--temperature"
                  value={draft.flag}
                  onChange={(event) => update(draft.key, { flag: event.target.value })}
                />
                <Input
                  size="sm"
                  aria-label={text.ruleEquals}
                  placeholder="4"
                  value={draft.equals}
                  onChange={(event) => update(draft.key, { equals: event.target.value })}
                />
              </div>
            ) : null}
          </div>
        );
      })}
      <div className="flex items-center gap-2">
        <Button
          size="xs"
          variant="outline"
          aria-disabled={full}
          onClick={() => {
            if (!full) props.onChange([...props.drafts, emptyRuleDraft()]);
          }}
        >
          <PlusIcon />
          {text.addRule}
        </Button>
        {full ? (
          <span className="text-sm text-muted-foreground">{text.rulesMax(RESEARCH_MAX_RULES)}</span>
        ) : null}
      </div>
    </fieldset>
  );
}
