import { useGT, useLocale } from "gt-react";
import { localizeDuration } from "./localizedDuration";
import type { TurnFoldStatus } from "./MessagesTimeline.logic";

export function TurnFoldLabel({
  status,
  duration: raw,
}: {
  status: TurnFoldStatus;
  duration: string | null;
}) {
  const gt = useGT();
  const locale = useLocale();
  const duration = raw && localizeDuration(raw, locale);
  switch (status) {
    case "stopped":
      return duration
        ? gt("You stopped after {duration}", { duration })
        : gt("You stopped this response");
    case "continued":
      return duration ? gt("Continued for {duration}", { duration }) : gt("Continued");
    case "worked":
      return duration ? gt("Worked for {duration}", { duration }) : gt("Worked");
  }
}
