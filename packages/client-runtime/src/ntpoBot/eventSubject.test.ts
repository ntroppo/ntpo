import { describe, expect, it } from "vite-plus/test";

import { ntpoBotEventSubjectSpan } from "./eventSubject.ts";

const routine = (name: string) => ({ kind: "routine" as const, id: "r1", name });

describe("ntpoBotEventSubjectSpan", () => {
  it("finds the name after the line's first word, even when the name repeats that word", () => {
    expect(
      ntpoBotEventSubjectSpan({ text: "Routine Routine paused", subject: routine("Routine") }),
    ).toEqual({ before: "Routine ", name: "Routine", after: " paused" });
  });

  it("a line that starts with its subject keeps its span, as before", () => {
    expect(
      ntpoBotEventSubjectSpan({ text: "Standup paused", subject: routine("Standup") }),
    ).toEqual({ before: "", name: "Standup", after: " paused" });
  });

  it("a line without its subject's name, or without a subject, has no span", () => {
    expect(
      ntpoBotEventSubjectSpan({ text: "Routine paused", subject: routine("Standup") }),
    ).toBeUndefined();
    expect(ntpoBotEventSubjectSpan({ text: "Routine Standup paused" })).toBeUndefined();
  });
});
