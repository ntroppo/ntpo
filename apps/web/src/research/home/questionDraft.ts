import { Atom } from "effect/reactivity";
import { localDraft } from "../localDraft";
import { readPosition, writePosition } from "../shell/readingPosition";

export const emptyQuestion = { guided: true, question: "", reviewProject: null as string | null };
const last = "home-last-question";
export const lastTarget = () => readPosition(last);
export const questionKey = (target: string) => "home-question:" + target;
export const questionDraft = Atom.family((target: string) =>
  localDraft(
    questionKey(target),
    emptyQuestion,
    (raw) => {
      const data: unknown = JSON.parse(raw);
      if (
        !data ||
        typeof data !== "object" ||
        !("question" in data) ||
        typeof data.question !== "string" ||
        data.question.length > 2000
      )
        return emptyQuestion;
      return {
        guided: "guided" in data && data.guided === true,
        question: data.question,
        reviewProject: null,
      };
    },
    (value) => {
      // Never persist extracts copied from the handover dialog.
      if (!value.question || value.reviewProject) {
        if (readPosition(last) === target) writePosition(last, null);
        return null;
      }
      writePosition(last, target);
      return JSON.stringify({ guided: value.guided, question: value.question });
    },
  ).pipe(Atom.withLabel("research:home-question")),
);
