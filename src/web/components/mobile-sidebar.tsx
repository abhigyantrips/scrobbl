import { useState } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  DashboardCircleIcon,
  Logout01Icon,
  MusicNote01Icon,
  Notebook01Icon,
  Settings02Icon,
} from "@hugeicons/core-free-icons";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { ScrobblLogo } from "./scrobbl-logo";
import { SignOutConfirmDialog } from "./sign-out-dialog";

const PRIMARY_NAV = [
  { to: "/", label: "Overview", icon: DashboardCircleIcon },
  { to: "/diary", label: "Diary", icon: Notebook01Icon },
  { to: "/music", label: "Music", icon: MusicNote01Icon },
] as const;

export function MobileSidebar() {
  const { isMobile, setOpenMobile } = useSidebar();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  const go = (to: "/" | "/diary" | "/music" | "/settings") => {
    setOpenMobile(false);
    void navigate({ to });
  };

  if (!isMobile) {
    return null;
  }

  return (
    <>
      <Sidebar side="right">
        <SidebarHeader>
          <div className="sidebar-brand">
            <ScrobblLogo className="h-8 w-auto text-foreground" />
          </div>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarMenu>
              {PRIMARY_NAV.map((item) => {
                const active =
                  item.to === "/"
                    ? pathname === "/"
                    : pathname.startsWith(item.to);
                return (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton
                      aria-label={item.label}
                      aria-current={active ? "page" : undefined}
                      isActive={active}
                      onClick={() => go(item.to)}
                    >
                      <HugeiconsIcon icon={item.icon} size={18} />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                aria-label="Settings"
                aria-current={
                  pathname.startsWith("/settings") ? "page" : undefined
                }
                isActive={pathname.startsWith("/settings")}
                onClick={() => go("/settings")}
              >
                <HugeiconsIcon icon={Settings02Icon} size={18} />
                <span>Settings</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                className="sign-out-button"
                aria-label="Sign Out"
                onClick={() => {
                  setOpenMobile(false);
                  setConfirmSignOut(true);
                }}
              >
                <HugeiconsIcon icon={Logout01Icon} size={18} />
                <span>Sign Out</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>

      <SignOutConfirmDialog
        open={confirmSignOut}
        onOpenChange={setConfirmSignOut}
      />
    </>
  );
}
