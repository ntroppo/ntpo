import {
  ASSISTANT_CITATION_MAX_TEXT_LENGTH,
  ComposerContextId,
  type ComposerContextRecord,
  EnvironmentId,
  MessageId,
  PROVIDER_SEND_TURN_MAX_INPUT_CHARS,
  ThreadId,
} from "@ntpo/contracts";
import {
  expandAssistantCitationsForProvider,
  serializeAssistantCitation,
} from "@ntpo/shared/assistantCitations";
import { formatComposerContextReference } from "@ntpo/shared/composerContextReferences";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  isComposerSubmissionBlocked,
  providerInputForValidation,
  sideChatCommandOverAnswer,
  submitComposerDraft,
} from "./composerSubmission";

const assistantCitation = {
  version: 1 as const,
  environmentId: EnvironmentId.make("source-environment"),
  threadId: ThreadId.make("source-thread"),
  messageId: MessageId.make("source-message"),
  text: "Keep the parser shared.",
  start: 0,
  end: 23,
  prefix: "",
  suffix: "",
};

describe("submitComposerDraft", () => {
  it("keeps an oversized draft editable and sends a corrected follow-up", () => {
    let draft = "x".repeat(PROVIDER_SEND_TURN_MAX_INPUT_CHARS + 1);
    let validationMessage: string | null = null;
    const dispatchedDrafts: string[] = [];
    const preventDefault = vi.fn();

    const submit = () => {
      const result = submitComposerDraft({
        prompt: draft,
        submissionTarget: "provider-turn",
        event: { preventDefault },
        onSend: () => {
          dispatchedDrafts.push(draft);
        },
      });
      validationMessage = result.validationMessage;
    };

    submit();

    expect(dispatchedDrafts).toEqual([]);
    expect(draft).toHaveLength(PROVIDER_SEND_TURN_MAX_INPUT_CHARS + 1);
    expect(validationMessage).toBe(
      "Prompt is 1 character over the 120,000-character limit. Shorten or split it before sending.",
    );
    expect(preventDefault).toHaveBeenCalledOnce();

    draft = "Corrected prompt";
    submit();

    expect(dispatchedDrafts).toEqual(["Corrected prompt"]);
    expect(validationMessage).toBeNull();
  });

  it("blocks when appended context pushes the provider input over the shared limit", () => {
    const draft = "x".repeat(PROVIDER_SEND_TURN_MAX_INPUT_CHARS);
    const onSend = vi.fn();

    const result = submitComposerDraft({
      prompt: draft,
      providerInput: `${draft}\n\nTerminal context`,
      submissionTarget: "provider-turn",
      event: undefined,
      onSend,
    });

    expect(result).toEqual({
      validationMessage:
        "Prompt is 18 characters over the 120,000-character limit. Shorten or split it before sending.",
      didDispatch: false,
    });
    expect(draft).toHaveLength(PROVIDER_SEND_TURN_MAX_INPUT_CHARS);
    expect(onSend).not.toHaveBeenCalled();

    const correctedResult = submitComposerDraft({
      prompt: "Corrected prompt",
      providerInput: "Corrected prompt\n\nShort terminal context",
      submissionTarget: "provider-turn",
      event: undefined,
      onSend,
    });

    expect(correctedResult).toEqual({ validationMessage: null, didDispatch: true });
    expect(onSend).toHaveBeenCalledOnce();
  });

  const pageUrl = "https://example.test";
  const records = [
    {
      version: 1,
      contextId: ComposerContextId.make("terminal_1"),
      kind: "terminal",
      label: "Build",
      terminalId: "build",
      terminalLabel: "Build",
      lineStart: 1,
      lineEnd: 30_000,
      text: "x\n".repeat(30_000),
    },
    {
      version: 1,
      contextId: ComposerContextId.make("review_1"),
      kind: "review-comment",
      label: "Changes",
      sectionId: "changes",
      sectionTitle: "Changes",
      filePath: "app.ts",
      startIndex: 1,
      endIndex: 8000,
      rangeLabel: "1-8000",
      text: "Review",
      diff: "+<&\n".repeat(8000),
    },
    {
      version: 1,
      contextId: ComposerContextId.make("annotation_1"),
      kind: "preview-annotation",
      label: "Layout",
      annotationId: "layout",
      pageUrl,
      pageTitle: null,
      comment: "Review",
      targetSummary: "50 elements",
      styleChanges: [],
      elements: Array.from({ length: 50 }, () => ({
        pageUrl,
        pageTitle: null,
        tagName: "div",
        selector: null,
        htmlPreview: "x".repeat(2500),
        componentName: null,
        source: null,
        styles: "",
      })),
    },
  ] satisfies ComposerContextRecord[];

  it.each(records)("rejects oversized $kind context before dispatch", (record) => {
    const prompt =
      (record.kind === "review-comment" ? "x".repeat(90_000) : "") +
      formatComposerContextReference(record);
    const onSend = vi.fn();
    const result = submitComposerDraft({
      prompt,
      providerInput: providerInputForValidation(prompt, { version: 1, records: [record] }),
      submissionTarget: "provider-turn",
      event: undefined,
      onSend,
    });
    expect(result.validationMessage).toContain("over the 120,000-character limit");
    expect(result.didDispatch).toBe(false);
    expect(onSend).not.toHaveBeenCalled();
  });

  it("does not finish submission when the send boundary rejects composed provider input", () => {
    const preventDefault = vi.fn();

    const result = submitComposerDraft({
      prompt: "Sendable raw draft",
      submissionTarget: "provider-turn",
      event: { preventDefault },
      onSend: () => false,
    });

    expect(result).toEqual({ validationMessage: null, didDispatch: false });
    expect(preventDefault).toHaveBeenCalledOnce();
  });

  it.each(["draft", "composed provider input"])(
    "blocks a %s when citation expansion exceeds the shared limit",
    (source) => {
      const citation = serializeAssistantCitation(assistantCitation);
      const followUp = `Explain ${citation}\n\nTerminal context`;
      const providerInput = `${"x".repeat(
        PROVIDER_SEND_TURN_MAX_INPUT_CHARS -
          expandAssistantCitationsForProvider(followUp).length +
          1,
      )}${followUp}`;
      const onSend = vi.fn();
      const preventDefault = vi.fn();

      expect(providerInput.length).toBeLessThan(PROVIDER_SEND_TURN_MAX_INPUT_CHARS);
      const result = submitComposerDraft({
        prompt: source === "draft" ? providerInput : "Explain the quote",
        ...(source === "composed provider input" ? { providerInput } : {}),
        submissionTarget: "provider-turn",
        event: { preventDefault },
        onSend,
      });

      expect(result).toEqual({
        validationMessage:
          "Prompt is 1 character over the 120,000-character limit. Shorten or split it before sending.",
        didDispatch: false,
      });
      expect(onSend).not.toHaveBeenCalled();
      expect(preventDefault).toHaveBeenCalledOnce();
    },
  );

  it("keeps the encoded-message limit when citation expansion is shorter", () => {
    const citation = serializeAssistantCitation({
      ...assistantCitation,
      text: "é".repeat(ASSISTANT_CITATION_MAX_TEXT_LENGTH),
      end: ASSISTANT_CITATION_MAX_TEXT_LENGTH,
    });
    const draft = `${"x".repeat(
      PROVIDER_SEND_TURN_MAX_INPUT_CHARS - citation.length + 1,
    )}${citation}`;
    const onSend = vi.fn();

    expect(expandAssistantCitationsForProvider(draft).length).toBeLessThan(
      PROVIDER_SEND_TURN_MAX_INPUT_CHARS,
    );
    const result = submitComposerDraft({
      prompt: draft,
      submissionTarget: "provider-turn",
      event: undefined,
      onSend,
    });

    expect(result).toEqual({
      validationMessage:
        "Prompt is 1 character over the 120,000-character limit. Shorten or split it before sending.",
      didDispatch: false,
    });
    expect(onSend).not.toHaveBeenCalled();
  });

  it("sends canonical citations when expanded input fits exactly after trimming", () => {
    const citation = serializeAssistantCitation(assistantCitation);
    const draft = ` ${"x".repeat(
      PROVIDER_SEND_TURN_MAX_INPUT_CHARS - expandAssistantCitationsForProvider(citation).length,
    )}${citation} \n`;
    const dispatchedDrafts: string[] = [];

    const result = submitComposerDraft({
      prompt: draft,
      submissionTarget: "provider-turn",
      event: undefined,
      onSend: () => {
        dispatchedDrafts.push(draft);
      },
    });

    expect(result).toEqual({ validationMessage: null, didDispatch: true });
    expect(dispatchedDrafts).toEqual([draft]);
    expect(dispatchedDrafts[0]).toContain(citation);
    expect(dispatchedDrafts[0]).not.toContain("<assistant_citations>");
  });

  it("does not apply citation-expanded prompt limits to pending user input answers", () => {
    const citation = serializeAssistantCitation(assistantCitation);
    const answer = `${"x".repeat(PROVIDER_SEND_TURN_MAX_INPUT_CHARS - citation.length)}${citation}`;
    const onSend = vi.fn();

    expect(expandAssistantCitationsForProvider(answer).length).toBeGreaterThan(
      PROVIDER_SEND_TURN_MAX_INPUT_CHARS,
    );
    const result = submitComposerDraft({
      prompt: answer,
      submissionTarget: "pending-user-input",
      event: undefined,
      onSend,
    });

    expect(result).toEqual({ validationMessage: null, didDispatch: true });
    expect(onSend).toHaveBeenCalledOnce();
  });
});

describe("isComposerSubmissionBlocked", () => {
  const sendBlocked = {
    noProviderAvailable: true,
    sendDisabledReason: "Messages loading",
    attachmentBlockReason: null,
    environmentUnavailable: false,
  };

  // regression: #9318
  it("lets a pending answer through while provider-turn sends are blocked", () => {
    expect(
      isComposerSubmissionBlocked({ ...sendBlocked, submissionTarget: "pending-user-input" }),
    ).toBe(false);
    expect(isComposerSubmissionBlocked({ ...sendBlocked, submissionTarget: "provider-turn" })).toBe(
      true,
    );
  });

  it("still blocks a pending answer on its attachments or a lost connection", () => {
    const answer = { ...sendBlocked, submissionTarget: "pending-user-input" as const };
    expect(
      isComposerSubmissionBlocked({ ...answer, attachmentBlockReason: "Attach the file again" }),
    ).toBe(true);
    expect(isComposerSubmissionBlocked({ ...answer, environmentUnavailable: true })).toBe(true);
  });
});

describe("sideChatCommandOverAnswer", () => {
  const answer = { sideChatAvailable: true, hasAttachmentsOrContext: false };

  // regression: /side typed while a question was open became the answer text
  it("lets /side open the side chat instead of answering the open question", () => {
    expect(sideChatCommandOverAnswer({ ...answer, answer: "/side what changed?" })).toEqual({
      prompt: "what changed?",
    });
  });

  it("keeps the text as the answer when no side chat can take it", () => {
    expect(sideChatCommandOverAnswer({ ...answer, answer: "Purple" })).toBeNull();
    expect(
      sideChatCommandOverAnswer({ ...answer, answer: "/side why?", sideChatAvailable: false }),
    ).toBeNull();
    expect(
      sideChatCommandOverAnswer({ ...answer, answer: "/side why?", hasAttachmentsOrContext: true }),
    ).toBeNull();
  });
});
