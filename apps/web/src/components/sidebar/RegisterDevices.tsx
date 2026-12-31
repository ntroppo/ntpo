import { useRef, useState } from "react";
import { PlusIcon, SearchIcon, XIcon } from "~/components/solar";
import { desktopSshHostsStateAtom } from "~/state/desktopSshHosts";
import { useEnvironmentQuery } from "~/state/query";
import { useRegisteredAliases } from "~/state/registeredSshHosts";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogPopup,
  DialogTitle,
  DialogHeader,
  DialogFooter,
  DialogPanel,
  DialogTrigger,
} from "../ui/dialog";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { AddServerForm, useServerForNewHosts } from "./AddServerForm";

export function RegisterDevices({ ko, saved }: { ko: boolean; saved: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const title = ko ? "기기 추가" : "Add device";
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="icon-xs" variant="ghost-muted" aria-label={title} />}>
        <PlusIcon className="size-4" />
      </DialogTrigger>
      <DialogPopup className="max-w-md">
        {open ? <RegistrationForm ko={ko} saved={saved} close={() => setOpen(false)} /> : null}
      </DialogPopup>
    </Dialog>
  );
}

function RegistrationForm({
  ko,
  saved,
  close,
}: {
  ko: boolean;
  saved: readonly string[];
  close: () => void;
}) {
  const { data, refresh, error, isPending } = useEnvironmentQuery(desktopSshHostsStateAtom);
  const [aliases, save] = useRegisteredAliases();
  const [search, setSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const environmentId = useServerForNewHosts();
  const [adding, setAdding] = useState(false);
  const [picked, pick] = useState<ReadonlySet<string>>(new Set());
  const known = new Set([...aliases, ...saved]);
  const names = Array.from(
    new Set(
      (data ?? [])
        .filter((h) => h.source === "ssh-config" && !known.has(h.alias))
        .map((h) => h.alias),
    ),
  );
  const visible = names.filter((n) => n.toLowerCase().includes(search.trim().toLowerCase()));
  const valid = names.filter((n) => picked.has(n));
  const placeholder = ko ? "SSH 기기 이름 검색" : "Search SSH aliases";
  if (adding && environmentId)
    return (
      <AddServerForm
        environmentId={environmentId}
        configured={(data ?? []).filter((h) => h.source === "ssh-config").map((h) => h.alias)}
        ko={ko}
        onAdded={(alias) => {
          save((previous) => Array.from(new Set([...previous, alias])));
          refresh();
        }}
        back={() => setAdding(false)}
        close={close}
      />
    );
  return (
    <>
      <DialogHeader>
        <DialogTitle>{ko ? "기기 추가" : "Add device"}</DialogTitle>
      </DialogHeader>
      <DialogPanel>
        <InputGroup>
          <InputGroupAddon align="inline-start">
            <SearchIcon aria-hidden className="size-3.5 text-muted-foreground" />
          </InputGroupAddon>
          <InputGroupInput
            ref={searchInputRef}
            autoFocus
            type="search"
            aria-label={placeholder}
            placeholder={placeholder}
            value={search}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && search.length > 0) {
                e.preventDefault();
                e.stopPropagation();
                setSearch("");
              }
            }}
          />
          {search.length > 0 || searchFocused ? (
            <InputGroupAddon align="inline-end">
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={
                  search.length > 0
                    ? ko
                      ? "검색어 지우기"
                      : "Clear search"
                    : ko
                      ? "검색 닫기"
                      : "Close search"
                }
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (search.length > 0) {
                    setSearch("");
                    searchInputRef.current?.focus();
                  } else {
                    searchInputRef.current?.blur();
                  }
                }}
              >
                <XIcon aria-hidden className="size-3.5" />
              </Button>
            </InputGroupAddon>
          ) : null}
        </InputGroup>
        <div className="my-3 max-h-[45dvh] overflow-y-auto">
          {error ? (
            <div role="alert">
              {ko ? "SSH 설정을 읽지 못했어요." : "Could not read SSH configuration."}{" "}
              <Button variant="ghost" onClick={refresh}>
                {ko ? "다시 시도" : "Retry"}
              </Button>
            </div>
          ) : visible.length ? (
            visible.map((name) => (
              <label
                key={name}
                className="flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-2 py-2 hover:bg-accent"
              >
                <Checkbox
                  checked={picked.has(name)}
                  onCheckedChange={(checked) =>
                    pick((current) => {
                      const next = new Set(current);
                      if (checked) next.add(name);
                      else next.delete(name);
                      return next;
                    })
                  }
                />
                <span className="min-w-0 wrap-anywhere text-sm">{name}</span>
              </label>
            ))
          ) : (
            <p className="py-4 text-center text-detail text-muted-foreground">
              {isPending
                ? ko
                  ? "기기 확인 중…"
                  : "Checking devices…"
                : search
                  ? ko
                    ? "검색 결과가 없어요."
                    : "No matches."
                  : ko
                    ? "SSH 설정에 추가할 기기가 없어요."
                    : "No more devices in your SSH config."}
            </p>
          )}
        </div>
        {environmentId ? (
          <Button variant="outline" onClick={() => setAdding(true)}>
            <PlusIcon />
            {ko ? "새 서버 추가" : "Add a new server"}
          </Button>
        ) : null}
      </DialogPanel>
      <DialogFooter>
        <Button variant="ghost-muted" onClick={close}>
          {ko ? "취소" : "Cancel"}
        </Button>
        <Button
          disabled={!!error || !valid.length || isPending}
          onClick={() => {
            save((previous) => Array.from(new Set([...previous, ...valid])));
            close();
          }}
        >
          {ko
            ? valid.length
              ? valid.length + "대 등록"
              : "선택한 기기 등록"
            : "Add selected (" + valid.length + ")"}
        </Button>
      </DialogFooter>
    </>
  );
}
