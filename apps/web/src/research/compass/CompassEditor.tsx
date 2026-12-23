import { RESEARCH_MAX_CONSTRAINTS, type ResearchCompass } from "@ntpo/contracts";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";

import { isResearchReason } from "../client";
import { useResearch, useResearchAction, useResearchCan } from "../context";
import { useResearchText } from "../i18n";
import { ResearchFailureNotice } from "../ui";
import { constraintsText, GOAL_MAX_LENGTH, parseConstraints } from "./compassLogic";

export function CompassEditor(props: {
  readonly compass: ResearchCompass;
  readonly onChanged: (compass: ResearchCompass) => void;
  readonly onStale: () => Promise<ResearchCompass | null>;
}) {
  const text = useResearchText();
  const { calls } = useResearch();
  const canWrite = useResearchCan("compassUpdate");
  const action = useResearchAction();
  const [goal, setGoal] = useState(props.compass.goal);
  const [constraints, setConstraints] = useState(constraintsText(props.compass));
  const [reloaded, setReloaded] = useState(false);
  const parsed = parseConstraints(constraints);
  const goalTooLong = goal.length > GOAL_MAX_LENGTH;
  const save = async () => {
    if (!canWrite || !parsed.ok || goalTooLong || action.pending) return;
    setReloaded(false);
    const result = await action.run(() =>
      calls.compassUpdate({
        projectId: props.compass.projectId,
        expectedRevision: props.compass.revision,
        goal: goal.trim(),
        constraints: [...parsed.constraints],
      }),
    );
    if (result === null) return;
    if (result.ok) {
      props.onChanged(result.value);
      return;
    }
    if (isResearchReason(result.failure, "revision_conflict")) {
      const latest = await props.onStale();
      if (latest !== null) {
        setGoal(latest.goal);
        setConstraints(constraintsText(latest));
        setReloaded(true);
        action.clear();
      }
    }
  };
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-medium text-foreground">
        {text.goalField}
        <Textarea
          size="sm"
          value={goal}
          placeholder={text.goalHint}
          aria-invalid={goalTooLong}
          onChange={(event) => setGoal(event.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium text-foreground">
        {text.constraintsField}
        <Textarea
          size="sm"
          value={constraints}
          placeholder={text.constraintsHint}
          aria-invalid={!parsed.ok}
          onChange={(event) => setConstraints(event.target.value)}
        />
      </label>
      {!parsed.ok ? (
        <p role="alert" className="text-reading text-destructive-foreground">
          {text.tooManyConstraints(RESEARCH_MAX_CONSTRAINTS)}
        </p>
      ) : null}
      {reloaded ? (
        <p role="status" className="text-reading text-foreground" data-testid="compass-reloaded">
          {text.compassReloaded}
        </p>
      ) : null}
      <ResearchFailureNotice failure={action.failure} />
      <div className="flex items-center justify-end gap-2">
        <span className="text-sm text-muted-foreground">
          {text.revision(props.compass.revision)}
        </span>
        <Button
          type="submit"
          size="xs"
          aria-disabled={!canWrite || !parsed.ok || goalTooLong || action.pending}
        >
          {action.pending ? text.saving : text.saveGoal}
        </Button>
      </div>
    </form>
  );
}
