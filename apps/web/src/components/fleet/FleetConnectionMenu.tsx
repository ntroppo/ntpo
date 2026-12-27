import { EllipsisIcon } from "../solar";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

/** The page's one way to its connections, on the list and the graph alike. */
export function FleetConnectionMenu({
  ko,
  onManage,
  onAddSsh,
}: {
  readonly ko: boolean;
  readonly onManage: () => void;
  readonly onAddSsh: (() => void) | undefined;
}) {
  const label = ko ? "장비 더보기" : "More device options";
  return (
    <Menu>
      <Tooltip>
        <TooltipTrigger
          render={
            <MenuTrigger
              render={<Button size="icon-sm" variant="ghost-muted" />}
              aria-label={label}
            />
          }
        >
          <EllipsisIcon aria-hidden />
        </TooltipTrigger>
        <TooltipPopup>{label}</TooltipPopup>
      </Tooltip>
      <MenuPopup align="end">
        <MenuItem onClick={onManage}>{ko ? "연결 관리" : "Connections"}</MenuItem>
        {onAddSsh ? (
          <MenuItem onClick={() => onAddSsh()}>{ko ? "기기 추가" : "Add device"}</MenuItem>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}
