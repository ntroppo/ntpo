import { ANSWER_REPORT_EMAIL } from "@ntpo/shared/answerReport";
import { useGT } from "gt-react";
import { useId, useState } from "react";

import {
  answerReportMail,
  closeAnswerReport,
  openAnswerReportMail,
  useAnswerReportStore,
  type AnswerReportSubject,
} from "../answerReport";
import { APP_VERSION } from "../branding";
import { writeTextToClipboard } from "../hooks/useCopyToClipboard";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "./ui/dialog";
import { Label } from "./ui/label";
import { Radio, RadioGroup } from "./ui/radio-group";
import { Textarea } from "./ui/textarea";
import { stackedThreadToast, toastManager } from "./ui/toast";

export function AnswerReportDialogHost() {
  const subject = useAnswerReportStore((state) => state.subject);
  return subject ? <AnswerReportDialog subject={subject} /> : null;
}

function AnswerReportDialog({ subject }: { subject: AnswerReportSubject }) {
  const gt = useGT();
  const id = useId();
  const [reason, setReason] = useState("harmful");
  const [details, setDetails] = useState("");
  const [includeAnswer, setIncludeAnswer] = useState(false);
  const reasons = [
    { value: "harmful", label: gt("Harmful or offensive") },
    { value: "wrong", label: gt("Not true") },
    { value: "rights", label: gt("Privacy or copyright problem") },
    { value: "other", label: gt("Another reason") },
  ];

  const copy = async (report: string) => {
    const copied = await writeTextToClipboard(report).catch(() => false);
    toastManager.add({
      type: copied ? "success" : "error",
      title: copied ? gt("Copied") : gt("Could not copy"),
    });
  };
  const write = async () => {
    const mailSubject = `[ntpo] ${gt("Report answer")}: ${reasons.find((option) => option.value === reason)?.label}`;
    const body = [
      details.trim(),
      [subject.model && `${gt("Model")}: ${subject.model}`, `ntpo ${APP_VERSION}`]
        .filter(Boolean)
        .join("\n"),
      includeAnswer && subject.text ? `${gt("Reported answer")}:\n${subject.text}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    const mail = answerReportMail({
      subject: mailSubject,
      body,
      cutNote: gt("(Cut here because the mail was too long.)"),
    });
    closeAnswerReport();
    const opened = await openAnswerReportMail(mail.url);
    toastManager.add(
      stackedThreadToast({
        type: opened ? "info" : "warning",
        title: !opened
          ? gt("Could not open a mail app.")
          : mail.cut
            ? gt("The mail holds only the beginning because the report is long.")
            : gt("Did the mail not open?"),
        description: gt("Copy the report and send it to {address}.", {
          address: ANSWER_REPORT_EMAIL,
        }),
        actionProps: {
          children: gt("Copy report"),
          onClick: () => void copy(`${mailSubject}\n\n${body}`),
        },
        data: { hideCopyButton: true },
      }),
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeAnswerReport();
      }}
    >
      <DialogPopup className="sm:max-w-md">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void write();
          }}
        >
          <DialogHeader>
            <DialogTitle>{gt("Report answer")}</DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-4 pt-2">
              <RadioGroup
                aria-label={gt("Reason")}
                value={reason}
                onValueChange={(value) => setReason(String(value))}
              >
                {reasons.map((option) => (
                  <Label key={option.value}>
                    <Radio value={option.value} />
                    {option.label}
                  </Label>
                ))}
              </RadioGroup>
              <Textarea
                aria-label={gt("Details (optional)")}
                placeholder={gt("Details (optional)")}
                value={details}
                onChange={(event) => setDetails(event.target.value)}
              />
              {subject.text ? (
                <Label htmlFor={`${id}-answer`}>
                  <Checkbox
                    id={`${id}-answer`}
                    checked={includeAnswer}
                    onCheckedChange={setIncludeAnswer}
                  />
                  {gt("Include this answer")}
                </Label>
              ) : null}
              <p className="text-sm text-muted-foreground">
                {gt("Your mail app opens. You can edit the mail before you send it.")}
              </p>
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeAnswerReport}>
              {gt("Cancel")}
            </Button>
            <Button type="submit">{gt("Write mail")}</Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
