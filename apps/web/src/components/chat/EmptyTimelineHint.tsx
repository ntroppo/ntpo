import { useResearchLocale } from "~/research/i18n";

export function EmptyTimelineHint() {
  const ko = useResearchLocale() === "ko";
  return (
    <p className="text-sm text-muted-foreground">
      {ko ? "메시지를 보내 대화를 시작해 보세요." : "Send a message to start the conversation."}
    </p>
  );
}
