import { ntpoBotEventSubjectSpan, type NtpoBotRow } from "@ntpo/client-runtime/ntpoBot";
import { ChannelTaskId } from "@ntpo/contracts";
import { Link } from "@tanstack/react-router";

import { CalendarIcon } from "~/components/solar";

import { ntpoBotSearch, useNtpoBotMember } from "./ntpoBotMemberContext";

const CHIP =
  "mx-0.5 inline-flex items-center gap-1 rounded-full border border-border px-1.5 align-middle text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring";

/**
 * An event line's words, with the routine or task it names as a chip that opens it: a routine in
 * the bot's home, a task in its own view. A routine with nowhere to open is plain text.
 */
export function NtpoBotEventText({
  row,
  onOpenRoutine,
}: {
  readonly row: Extract<NtpoBotRow, { kind: "event" }>;
  /** How to open a routine by id, or undefined when it no longer exists. */
  readonly onOpenRoutine?: ((routineId: string) => (() => void) | undefined) | undefined;
}) {
  const member = useNtpoBotMember();
  const subject = row.subject;
  const span = ntpoBotEventSubjectSpan(row);
  if (subject === undefined || span === undefined) return row.text;
  const label = (subject.kind === "routine" ? "Open routine " : "Open task ") + subject.name;
  const openRoutine = subject.kind === "routine" ? onOpenRoutine?.(subject.id) : undefined;
  const chip =
    subject.kind === "task" ? (
      <Link
        to="/bot"
        search={{
          task: ChannelTaskId.make(subject.id),
          taskTitle: subject.name,
          ...ntpoBotSearch(member),
        }}
        aria-label={label}
        className={CHIP}
      >
        {subject.name}
      </Link>
    ) : openRoutine === undefined ? null : (
      <button type="button" aria-label={label} onClick={openRoutine} className={CHIP}>
        <CalendarIcon aria-hidden className="size-3" />
        {subject.name}
      </button>
    );
  if (chip === null) return row.text;
  return (
    <>
      {span.before}
      {chip}
      {span.after}
    </>
  );
}
