import type { MasterRoute } from "@ntpo/contracts";
import { ProviderLogo } from "~/components/chat/ProviderLogo";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { useReviewerNames, type ReviewerName } from "./reviewSettings";

export const routeKey = (route: { readonly instanceId: string; readonly model: string }) =>
  JSON.stringify([route.instanceId, route.model]);
export function Reviewer({ name }: { readonly name: ReviewerName }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {name.driver && <ProviderLogo driver={name.driver} className="size-3.5" />}
      <span className="min-w-0 truncate">{name.name}</span>
    </span>
  );
}

export function ReviewRouteSelect({
  routes,
  route,
  soft = false,
  disabled,
  ko,
  onChange,
}: {
  readonly routes: ReadonlyArray<MasterRoute>;
  readonly route: Pick<MasterRoute, "instanceId" | "model">;
  readonly soft?: boolean;
  readonly disabled: boolean;
  readonly ko: boolean;
  readonly onChange: (key: string) => void;
}) {
  const nameOf = useReviewerNames();
  return (
    <Select<string>
      value={routeKey(route)}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      <SelectTrigger
        {...(soft ? { variant: "soft" as const } : { size: "sm" as const })}
        aria-label={ko ? "검수 모델" : "Review model"}
      >
        <SelectValue>{() => <Reviewer name={nameOf(route)} />}</SelectValue>
      </SelectTrigger>
      <SelectPopup align={soft ? "end" : "start"} alignItemWithTrigger={false} sideOffset={5}>
        {routes.map((item) => (
          <SelectItem key={routeKey(item)} value={routeKey(item)} label={nameOf(item).name}>
            <Reviewer name={nameOf(item)} />
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}
