import { useState } from "react";
import { PencilIcon, XIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { tr } from "./translations";
import type { Panel } from "./Inspector";
import type { ClaimKind } from "../../../../../packages/research-workbench-core/src/index.ts";
import { latest } from "../../../../../packages/research-workbench-core/src/model.ts";
export function InspectorHeader(props: Panel) {
  const { state, version, claim, resume, update, write } = props;
  const closeButton = (
    <Button
      size="icon-sm"
      variant="ghost-muted"
      data-review="close"
      aria-label={tr("검토 닫기")}
      title={tr("검토 닫기")}
      onClick={props.close}
    >
      <XIcon />
    </Button>
  );
  const [editing, setEditing] = useState(false);
  const [kind, type] = useState<ClaimKind>(claim.kind);
  const kinds = {
    observation: tr("관측"),
    comparison: tr("비교"),
    causal: tr("원인"),
    generalization: tr("일반화"),
  };
  const claims = state.claims.filter((c) => c.version === version.id);
  const archived = state.project.archived;
  const editor = (
    <fieldset className="min-w-0 space-y-3 py-2" disabled={archived}>
      {claim.quote && (
        <blockquote className="rounded-md border-s-2 border-s-border bg-muted/50 px-3 py-2 text-sm leading-relaxed">
          {claim.quote}
        </blockquote>
      )}

      <label className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
        {tr("검토 문장")}
        <Textarea value={resume.draft} onChange={(e) => update({ draft: e.target.value })} />
      </label>
      <div data-review="row" className="flex min-w-0 flex-wrap items-center gap-2">
        <ChoiceSelect
          inline
          aria-label={tr("주장 유형")}
          value={String(kind ?? "")}
          options={Object.entries(kinds).map(([id, label]) => ({
            value: String(id),
            label: String(label),
          }))}
          onValueChange={(selected) => type(selected as ClaimKind)}
        />
        {(claim.text !== resume.draft || claim.kind !== kind) && (
          <Button
            variant="secondary"
            size="sm"
            disabled={!resume.draft.trim()}
            onClick={() =>
              write(
                "claims.create",
                {
                  source: claim.source,
                  text: resume.draft,
                  kind,
                  parent: claim.id,
                },
                (id) => update({ claim: id }),
              )
            }
          >
            {tr("수정본 등록")}
          </Button>
        )}
      </div>
    </fieldset>
  );
  const status = latest(state.decisions, claim.id)?.status;
  const statuses = {
    supported: tr("채택"),
    needs_evidence: tr("보류"),
    rejected: tr("기각"),
  };
  return (
    <div>
      {claims.length > 1 && (
        <div
          data-review="inspector-head"
          className="flex h-10 min-w-0 items-center gap-2 border-b border-border px-3"
        >
          <div className="min-w-0 flex-1">
            <ChoiceSelect
              inline
              aria-label={tr("검토할 주장")}
              value={claim.id}
              options={claims.map((c) => ({ value: c.id, label: c.text }))}
              onValueChange={(selected) =>
                update({
                  claim: selected,
                  draft: claims.find((c) => c.id === selected)?.text ?? "",
                })
              }
            />
          </div>
          {closeButton}
        </div>
      )}
      <div data-review="claim" className="space-y-2 px-4 pt-3">
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1 text-base font-medium leading-snug wrap-anywhere">
            {!editing && claim.text}
          </p>
          {claims.length <= 1 && closeButton}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span data-review="claim-status" className="text-meta text-muted-foreground">
            {status && statuses[status] + " · "}
            {kinds[claim.kind]}
          </span>
          {!archived && (
            <Button
              size="icon-xs"
              variant="ghost-muted"
              className="ms-auto"
              aria-label={editing ? tr("취소") : tr("주장 수정")}
              title={editing ? tr("취소") : tr("주장 수정")}
              aria-expanded={editing}
              onClick={() => setEditing(!editing)}
            >
              <PencilIcon />
            </Button>
          )}
        </div>
      </div>
      {(archived || editing) && (
        <div className="space-y-2 px-4 py-3">
          {archived && (
            <p className="text-sm leading-relaxed text-muted-foreground">
              {tr("보관된 자료예요. 설정에서 보관을 해제해 주세요.")}
            </p>
          )}

          {editing && editor}
        </div>
      )}
    </div>
  );
}
