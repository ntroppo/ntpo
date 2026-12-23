import { Toolbar } from "@base-ui/react/toolbar";
import { type ProviderInstanceId } from "@ntpo/contracts";
import { observeResize } from "~/lib/observeResize";
import { memo, useState, useRef } from "react";
import { SelectionIndicator } from "../ui/SelectionIndicator";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PlusIcon,
  SparklesIcon,
  StarIcon,
} from "~/components/solar";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { cn } from "~/lib/utils";
import {
  isProviderInstancePickerReady,
  shouldShowInstanceBadge,
  type ProviderInstanceEntry,
} from "../../providerInstances";

/** Why an agent cannot be picked, short enough to sit beside its name. */
function unavailableReason(entry: ProviderInstanceEntry, ko: boolean): string {
  if (entry.installed && entry.snapshot.auth.status === "unauthenticated")
    return ko ? "로그인 필요" : "Sign in";
  if (entry.enabled && !entry.installed) return ko ? "설치 필요" : "Not installed";
  return ko ? "사용 불가" : "Unavailable";
}

function describeUnavailableInstance(entry: ProviderInstanceEntry, ko: boolean): string {
  const label = entry.displayName;
  if (!entry.enabled || entry.status === "disabled") {
    return ko ? `${label} · 설정에서 꺼져 있어요.` : `${label}: Disabled in settings.`;
  }
  if (entry.status === "ready" && entry.isAvailable) {
    return label;
  }
  const kind =
    entry.status === "error" ? "Unavailable" : entry.status === "warning" ? "Limited" : "Not ready";
  const msg = entry.snapshot.message?.trim();
  if (ko) {
    const status =
      entry.status === "error" ? "사용 불가" : entry.status === "warning" ? "제한됨" : "준비 중";
    return [label, status, msg].filter(Boolean).join(" · ");
  }
  return msg ? `${label}: ${kind}. ${msg}` : `${label}: ${kind}.`;
}

const tabClass =
  "relative flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-md px-2.5 text-xs font-medium text-muted-foreground hover:bg-foreground/5 hover:text-foreground aria-pressed:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-50";

function revealTab(node: HTMLButtonElement | null) {
  node?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

export const ModelPickerSidebar = memo(function ModelPickerSidebar(props: {
  ko: boolean;
  searching: boolean;
  vertical?: boolean;
  selectedInstanceId: ProviderInstanceId | "favorites";
  onSelectInstance: (instanceId: ProviderInstanceId | "favorites") => void;
  onFocusSearch: () => void;
  instanceEntries: ReadonlyArray<ProviderInstanceEntry>;
  showFavorites?: boolean;
  disabledInstanceIds?: ReadonlySet<ProviderInstanceId>;
  selectableUnavailableInstanceIds?: ReadonlySet<ProviderInstanceId>;
  getDisabledInstanceTooltip?: (entry: ProviderInstanceEntry) => string;
  newBadgeInstanceIds?: ReadonlySet<ProviderInstanceId>;
  /** Shows an "Add provider" button at the end of the tabs. */
  onAddProvider?: () => void;
  addProviderDisabledReason?: string | null;
}) {
  const { vertical } = props;
  const itemClass = cn(
    tabClass,
    vertical &&
      "h-9 w-full justify-start rounded-lg text-sm aria-pressed:bg-foreground/10 motion-safe:transition-colors",
  );
  const strip = useRef<HTMLDivElement | null>(null);
  const [left, setLeft] = useState(false);
  const [right, setRight] = useState(false);
  const watchStrip = (node: HTMLDivElement | null) => {
    if (!node || !node.firstElementChild) return;
    strip.current = node;
    const update = () => {
      setLeft(node.scrollLeft > 1);
      setRight(node.scrollWidth - node.scrollLeft > node.clientWidth + 1);
    };
    const stop = observeResize([node, node.firstElementChild], update);
    node.addEventListener("scroll", update);
    update();
    return () => {
      strip.current = null;
      node.removeEventListener("scroll", update);
      stop();
    };
  };
  function scrollButton(back: boolean) {
    const Icon = back ? ChevronLeftIcon : ChevronRightIcon;
    const label = back
      ? props.ko
        ? "이전 에이전트 보기"
        : "Show earlier providers"
      : props.ko
        ? "다음 에이전트 보기"
        : "Show more providers";
    return (
      <Toolbar.Button
        type="button"
        aria-label={label}
        className={cn(
          "absolute inset-y-0 z-40 flex w-6 items-center justify-center rounded-md bg-popover text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          back ? "left-0" : "right-0",
        )}
        onClick={() => {
          const node = strip.current;
          if (!node) return;
          node.scrollBy({
            left: (back ? -1 : 1) * Math.max(48, node.clientWidth - 74),
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
              ? "instant"
              : "smooth",
          });
        }}
      >
        <Icon className="size-4" aria-hidden />
      </Toolbar.Button>
    );
  }
  const favorites = props.ko ? "즐겨찾기" : "Favorites";
  const selectedFavorites = !props.searching && props.selectedInstanceId === "favorites";
  return (
    <Toolbar.Root
      className={cn(
        "flex shrink-0 items-center gap-1 bg-muted/30 p-1.5",
        vertical &&
          "col-start-1 row-start-2 min-h-0 flex-col items-stretch border-r border-border/70 p-2",
      )}
      data-model-picker-sidebar="true"
      aria-label={props.ko ? "에이전트" : "Providers"}
      orientation={vertical ? "vertical" : "horizontal"}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (vertical) {
          if (event.key !== "ArrowRight") return;
          event.preventDefault();
          props.onFocusSearch();
          return;
        }
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        // Keep the vertical shortcuts from the former side rail.
        const buttons = [
          ...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
        ];
        const index = buttons.findIndex((button) => button === event.target);
        if (index < 0) return;
        event.preventDefault();
        const next = buttons[index + (event.key === "ArrowDown" ? 1 : -1)];
        if (next) next.focus();
        else props.onFocusSearch();
      }}
    >
      <div className="relative min-h-0 min-w-0 flex-1">
        {left && scrollButton(true)}
        <div
          ref={vertical ? undefined : watchStrip}
          className={
            vertical
              ? "h-full overflow-y-auto overscroll-contain"
              : "scroll-px-8 overflow-x-auto overscroll-x-contain [scrollbar-width:none]"
          }
          style={
            vertical
              ? undefined
              : {
                  maskImage: `linear-gradient(to right, transparent, black ${left ? "2rem" : "0px"}, black calc(100% - ${right ? "2rem" : "0px"}), transparent)`,
                }
          }
        >
          <div className={vertical ? "flex flex-col gap-0.5" : "selection-track flex w-max gap-1"}>
            {!vertical && <SelectionIndicator />}
            {(props.showFavorites ?? true) && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Toolbar.Button
                      className={itemClass}
                      ref={selectedFavorites ? revealTab : undefined}
                      data-model-picker-provider="favorites"
                      onClick={() => props.onSelectInstance("favorites")}
                      type="button"
                      aria-label={favorites}
                      aria-pressed={selectedFavorites}
                    >
                      <StarIcon
                        className={cn(
                          "size-4 shrink-0",
                          selectedFavorites && "fill-current text-warning",
                        )}
                        aria-hidden
                      />
                      <span className={vertical ? "truncate" : "sr-only"}>{favorites}</span>
                    </Toolbar.Button>
                  }
                />
                <TooltipPopup side="top">{favorites}</TooltipPopup>
              </Tooltip>
            )}
            {props.instanceEntries.map((entry) => {
              const isUnavailable = !isProviderInstancePickerReady(entry);
              const isContextDisabled = props.disabledInstanceIds?.has(entry.instanceId) ?? false;
              const unavailableSelectionIsReachable =
                props.selectableUnavailableInstanceIds?.has(entry.instanceId) ?? false;
              const isDisabled =
                (isUnavailable && !unavailableSelectionIsReachable) || isContextDisabled;
              const isSelected = !props.searching && props.selectedInstanceId === entry.instanceId;
              const showNewBadge = props.newBadgeInstanceIds?.has(entry.instanceId) ?? false;
              const showInstanceBadge = shouldShowInstanceBadge(entry, props.instanceEntries);

              const tooltip = isUnavailable
                ? describeUnavailableInstance(entry, props.ko)
                : isContextDisabled
                  ? (props.getDisabledInstanceTooltip?.(entry) ?? entry.displayName)
                  : showNewBadge
                    ? `${entry.displayName} (${props.ko ? "신규" : "New"})`
                    : entry.displayName;

              const button = (
                <Toolbar.Button
                  ref={isSelected ? revealTab : undefined}
                  className={itemClass}
                  data-model-picker-provider={entry.instanceId}
                  data-provider-accent-color={entry.accentColor}
                  onClick={() => !isDisabled && props.onSelectInstance(entry.instanceId)}
                  disabled={isDisabled}
                  focusableWhenDisabled={!isDisabled}
                  aria-pressed={isSelected}
                  type="button"
                  aria-label={
                    isUnavailable || isContextDisabled
                      ? tooltip
                      : showNewBadge
                        ? `${entry.displayName}, ${props.ko ? "신규" : "new"}`
                        : entry.displayName
                  }
                >
                  <ProviderInstanceIcon
                    driverKind={entry.driverKind}
                    displayName={entry.displayName}
                    accentColor={entry.accentColor}
                    showBadge={showInstanceBadge}
                    className="size-4.5"
                    iconClassName="size-4.5"
                    indicatorBackground="var(--popover)"
                    badgeClassName="h-3 min-w-3 px-0.5 text-5xs"
                  />
                  <span className={vertical ? "min-w-0 truncate" : "max-w-32 truncate"}>
                    {entry.displayName}
                  </span>
                  {vertical && (isUnavailable || isDisabled) ? (
                    <span className="ml-auto shrink-0 text-meta">
                      {unavailableReason(entry, props.ko)}
                    </span>
                  ) : null}
                  {showNewBadge ? (
                    <SparklesIcon className="size-3 text-update-foreground" aria-hidden />
                  ) : null}
                </Toolbar.Button>
              );

              return (
                <Tooltip key={entry.instanceId}>
                  <TooltipTrigger
                    render={isDisabled ? <span className="shrink-0">{button}</span> : button}
                  />
                  <TooltipPopup side="top">{tooltip}</TooltipPopup>
                </Tooltip>
              );
            })}
          </div>
        </div>
        {right && scrollButton(false)}
      </div>
      {props.onAddProvider ? (
        <AddProviderRailButton
          vertical={vertical === true}
          ko={props.ko}
          onAddProvider={props.onAddProvider}
          disabledReason={props.addProviderDisabledReason ?? null}
        />
      ) : null}
    </Toolbar.Root>
  );
});

function AddProviderRailButton(props: {
  vertical: boolean;
  ko: boolean;
  onAddProvider: () => void;
  disabledReason: string | null;
}) {
  const disabled = props.disabledReason !== null;
  const label = props.disabledReason ?? (props.ko ? "에이전트 추가" : "Add provider");
  return (
    <div
      className={
        props.vertical
          ? "shrink-0 border-t border-border/70 pt-1"
          : "w-9 shrink-0 border-l border-border/70 pl-1"
      }
      data-model-picker-add-provider="true"
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <Toolbar.Button
              className={cn(
                "relative isolate flex w-full cursor-pointer aspect-square items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:bg-foreground/10 focus-visible:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                props.vertical && "h-8 aspect-auto justify-start gap-2 px-2.5 text-sm",
                disabled && "opacity-50 cursor-not-allowed hover:bg-transparent",
              )}
              type="button"
              disabled={disabled}
              focusableWhenDisabled
              aria-label={label}
              onClick={() => {
                if (!disabled) props.onAddProvider();
              }}
            >
              <PlusIcon className="size-5 shrink-0" aria-hidden />
              {props.vertical && (props.ko ? "에이전트 추가" : "Add provider")}
            </Toolbar.Button>
          }
        />
        <TooltipPopup side="top" sideOffset={8} align="center">
          {label}
        </TooltipPopup>
      </Tooltip>
    </div>
  );
}
