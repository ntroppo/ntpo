import { ArrowRightIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";

import { useResearchText } from "../i18n";

export function OnboardingAgentActions(props: {
  readonly onContinue: () => void;
  readonly onFinish: () => void;
}) {
  const text = useResearchText();
  return (
    <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
      <Button variant="outline" onClick={props.onContinue}>
        {text.onboardingMore}
        <ArrowRightIcon className="size-3.5" />
      </Button>
      <Button autoFocus onClick={props.onFinish}>
        {text.onboardingFinish}
      </Button>
    </div>
  );
}
