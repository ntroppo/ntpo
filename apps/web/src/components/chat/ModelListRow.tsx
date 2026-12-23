import { type ProviderDriverKind, type ProviderInstanceId } from "@ntpo/contracts";
import { memo } from "react";
import { CheckIcon, StarIcon } from "~/components/solar";
import {
  getDisplayModelName,
  getProviderRowLabel,
  getTriggerDisplayModelLabel,
} from "./providerIconUtils";
import { ComboboxItem } from "../ui/combobox";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { Kbd } from "../ui/kbd";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { cn } from "~/lib/utils";
import { modelPickerModelKey } from "./modelPickerKeys";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";

export const ModelListRow = memo(function ModelListRow(props: {
  index: number;
  slug: string;
  name: string;
  shortName?: string | undefined;
  subProvider?: string | undefined;
  instanceId: ProviderInstanceId;
  driverKind: ProviderDriverKind;
  providerDisplayName: string;
  providerAccentColor?: string | undefined;
  isFavorite: boolean;
  ko: boolean;
  favoriteOnInteraction: boolean;
  keyboardHighlighted: boolean;
  isSelected: boolean;
  showSelection?: boolean;
  tile?: boolean;
  showProvider: boolean;
  preferShortName?: boolean;
  useTriggerLabel?: boolean;
  showNewBadge?: boolean;
  unavailable?: boolean;
  jumpLabel?: string | null;
  disabledReason?: string | null;
  onToggleFavorite: (instanceId: ProviderInstanceId, slug: string) => void;
}) {
  const model = {
    slug: props.slug,
    name: props.name,
    shortName: props.shortName,
    subProvider: props.subProvider,
  };
  const providerLabel = getProviderRowLabel(props.providerDisplayName, props.subProvider);

  const favoriteLabel = props.isFavorite
    ? props.ko
      ? "즐겨찾기 해제"
      : "Remove from favorites"
    : props.ko
      ? "즐겨찾기에 추가"
      : "Add to favorites";
  const row = (
    <ComboboxItem
      hideIndicator
      index={props.index}
      value={modelPickerModelKey(props.instanceId, props.slug)}
      disabled={Boolean(props.disabledReason)}
      className={cn(
        "group group/model relative w-full !min-w-0 max-w-full cursor-pointer",
        props.tile ? "min-h-15" : "min-h-9",
        props.disabledReason &&
          "data-disabled:pointer-events-auto data-disabled:cursor-not-allowed",
      )}
    >
      {props.showProvider && (
        <ProviderInstanceIcon
          driverKind={props.driverKind}
          displayName={props.providerDisplayName}
          accentColor={props.providerAccentColor}
          className={cn("size-5", !props.tile && "mr-1")}
          iconClassName="size-5"
          indicatorBackground="var(--popover)"
        />
      )}
      <div className="min-w-0 flex-1 text-left">
        <div className="flex min-w-0 items-center gap-2">
          <div className="min-w-0 truncate text-sm font-medium leading-snug">
            {props.useTriggerLabel
              ? getTriggerDisplayModelLabel(model)
              : getDisplayModelName(
                  model,
                  props.preferShortName ? { preferShortName: true } : undefined,
                )}
          </div>
          {props.showNewBadge ? (
            <span
              className="shrink-0 rounded border border-update/35 bg-update/15 px-0.5 py-px text-3xs font-bold uppercase leading-none tracking-wide text-update-foreground"
              aria-label={props.ko ? "신규 모델" : "New model"}
            >
              {props.ko ? "신규" : "New"}
            </span>
          ) : null}
          {props.unavailable ? (
            <Badge variant="outline" size="sm">
              {props.ko ? "사용 불가" : "Unavailable"}
            </Badge>
          ) : null}
        </div>
        {props.showProvider && (
          <div className="mt-0.5 flex items-center gap-1.5">
            <span className="truncate text-xs font-normal leading-snug text-muted-foreground">
              {providerLabel}
            </span>
            {props.tile && props.jumpLabel ? <Kbd>{props.jumpLabel}</Kbd> : null}
          </div>
        )}
      </div>

      <div
        className={cn("flex shrink-0 items-center", props.tile ? "flex-col gap-0.5" : "gap-1.5")}
      >
        {!props.tile && props.jumpLabel ? (
          <span className="opacity-0 group-hover/model:opacity-100 group-data-highlighted/model:opacity-100">
            <Kbd>{props.jumpLabel}</Kbd>
          </span>
        ) : null}
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                className={cn("shrink-0", !props.tile && "-mr-1")}
                onClick={(event) => {
                  event.stopPropagation();
                  props.onToggleFavorite(props.instanceId, props.slug);
                }}
                onKeyDown={(event) => {
                  event.stopPropagation();
                }}
                disabled={Boolean(props.disabledReason)}
                aria-label={favoriteLabel}
              >
                <StarIcon
                  className={cn(
                    "size-4 transition-opacity motion-reduce:transition-none",
                    props.favoriteOnInteraction &&
                      !props.isFavorite &&
                      !props.keyboardHighlighted &&
                      "opacity-0 group-hover/model:opacity-100 group-focus-within/model:opacity-100 pointer-coarse:opacity-100 [@media(hover:none)]:opacity-100",
                    props.isFavorite
                      ? "fill-current text-warning"
                      : !props.favoriteOnInteraction &&
                          "redesign:opacity-0 redesign:group-hover:opacity-100 redesign:group-data-highlighted:opacity-100 redesign:in-focus-visible:opacity-100 redesign:pointer-coarse:opacity-100",
                  )}
                />
              </Button>
            }
          />
          <TooltipPopup side="top" align="center">
            {favoriteLabel}
          </TooltipPopup>
        </Tooltip>
        {/* Last, and always reserved, so stars and the check keep fixed columns. */}
        {props.showSelection ? (
          <CheckIcon
            className={cn("size-4 text-foreground", !props.isSelected && "invisible")}
            aria-hidden="true"
          />
        ) : null}
      </div>
    </ComboboxItem>
  );

  if (!props.disabledReason) {
    return row;
  }

  return (
    <Tooltip>
      <TooltipTrigger render={row} />
      <TooltipPopup side="left" align="center">
        {props.disabledReason}
      </TooltipPopup>
    </Tooltip>
  );
});
