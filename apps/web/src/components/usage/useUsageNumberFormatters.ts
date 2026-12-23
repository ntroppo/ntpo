import { createUsageNumberFormatters } from "@ntpo/shared/usageFormat";
import { useLocale } from "gt-react";

export function useUsageNumberFormatters() {
  return createUsageNumberFormatters(useLocale());
}
