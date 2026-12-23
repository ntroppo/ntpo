import { useGT } from "gt-react";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

export function StudyProvenance({ value }: { readonly value: string }) {
  const gt = useGT();
  const label =
    value === "ntpo stdout metric parser v1"
      ? gt("ntpo stdout metric parser v1")
      : value === "isolated empty workspace"
        ? gt("isolated empty workspace")
        : value === "ntpo automatic study check v1"
          ? gt("ntpo automatic study check v1")
          : value;
  if (label === value) return <span>{value}</span>;
  return (
    <Tooltip>
      <TooltipTrigger render={<span tabIndex={0} data-study-provenance={value} />}>
        {label}
      </TooltipTrigger>
      <TooltipPopup>{value}</TooltipPopup>
    </Tooltip>
  );
}
