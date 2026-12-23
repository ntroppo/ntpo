import { ConnectionEnvironmentsSection } from "~/components/settings/ConnectionEnvironmentsSection";

import { useResearchText } from "../i18n";

export function OnboardingSshSection() {
  const text = useResearchText();
  return (
    <section aria-label={text.onboardingSshTitle} className="mt-5 flex flex-col gap-2">
      <h2 className="text-section font-semibold text-foreground">{text.onboardingSshTitle}</h2>
      <p className="text-reading leading-relaxed text-muted-foreground">{text.onboardingSshHint}</p>
      <ConnectionEnvironmentsSection searchable={false} />
    </section>
  );
}
