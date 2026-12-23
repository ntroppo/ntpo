import type { ReactNode, Ref } from "react";
import { SidebarContent, SidebarGroup } from "../ui/sidebar";
import { NtpoBotSidebarTabs } from "../ntpoBot/NtpoBotSidebarTabs";

export function SidebarExplorer({
  ref,
  header,
  showBots = true,
  children,
}: {
  ref?: Ref<HTMLDivElement>;
  header: ReactNode;
  showBots?: boolean;
  children: ReactNode;
}) {
  return (
    <SidebarContent
      ref={ref}
      className="min-h-full"
      fixedHeader={<SidebarGroup className="z-[1]">{header}</SidebarGroup>}
    >
      {showBots && <NtpoBotSidebarTabs inline />}
      {children}
    </SidebarContent>
  );
}
