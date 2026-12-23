import { Button } from "../ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";

export function NtpoBotMemberUnavailable({ onRetry }: { readonly onRetry: (() => void) | null }) {
  return (
    <Empty className="min-h-0 flex-1">
      <EmptyHeader className="max-w-md">
        <EmptyTitle>Couldn't load this bot</EmptyTitle>
        <EmptyDescription>
          {onRetry === null
            ? "Its computer isn't connected. This opens once ntpo reconnects."
            : "Check the connection to its computer, then try again."}
        </EmptyDescription>
      </EmptyHeader>
      {onRetry === null ? null : (
        <EmptyContent>
          <div className="flex justify-center">
            <Button size="sm" variant="outline" onClick={onRetry}>
              Try again
            </Button>
          </div>
        </EmptyContent>
      )}
    </Empty>
  );
}
