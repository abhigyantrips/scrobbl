import { useMemo, useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  DashboardCircleIcon,
  GameController01Icon,
  Logout01Icon,
  MusicNote01Icon,
  Notebook01Icon,
  Settings02Icon,
} from "@hugeicons/core-free-icons";
import {
  LIBRARY_SECTIONS,
  type LibrarySection,
} from "../../shared/types";
import { useActiveMediaSection } from "@/lib/active-media";
import {
  fetchNowPlaying,
  fetchSettings,
  fetchSyncStatus,
} from "@/lib/api";
import {
  KIND_TO_SLUG,
  LIBRARY_SECTION_LABELS,
  libraryPathForSection,
} from "@/lib/library-routes";
import { cn } from "@/lib/utils";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { KindIcon } from "./media-poster";
import { NowPlayingStrip } from "./now-playing-bar";
import { ScrobblLogo, ScrobblMark } from "./scrobbl-logo";
import { SignOutConfirmDialog } from "./sign-out-dialog";

const PRIMARY_NAV = [
  { to: "/", label: "Overview", icon: DashboardCircleIcon },
  { to: "/diary", label: "Diary", icon: Notebook01Icon },
] as const;

type HealthAttention = {
  severity: "error" | "warning";
  summary: string;
};

export function AppSidebar() {
  const { isMobile, state, setOpenMobile } = useSidebar();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const activeMedia = useActiveMediaSection();
  const navigate = useNavigate();
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  const isCollapsedDesktop = !isMobile && state === "collapsed";

  const { data: nowPlaying } = useQuery({
    queryKey: ["now-playing"],
    queryFn: fetchNowPlaying,
    refetchInterval: 30_000,
  });

  const { data: syncStatus } = useQuery({
    queryKey: ["sync-status"],
    queryFn: fetchSyncStatus,
    staleTime: 60_000,
  });

  const { data: settingsData } = useQuery({
    queryKey: ["settings"],
    queryFn: fetchSettings,
    staleTime: 60_000,
  });

  const visibleLibraries = useMemo<LibrarySection[]>(() => {
    return settingsData?.profile.visibleLibraries ?? [...LIBRARY_SECTIONS];
  }, [settingsData?.profile.visibleLibraries]);

  const healthAttention = useMemo<HealthAttention | null>(() => {
    const errors: string[] = [];
    if (syncStatus?.epic.needsReconnect) {
      errors.push("Epic Games needs reconnect");
    } else if (syncStatus?.epic.lastError) {
      errors.push("Epic Games sync error");
    }
    if (syncStatus?.steam.lastError) {
      errors.push("Steam sync error");
    }
    if (errors.length > 0) {
      return { severity: "error", summary: errors.join(" · ") };
    }

    const missingProviders = (settingsData?.providers ?? []).filter(
      (p) => !p.configured,
    );
    if (missingProviders.length > 0) {
      const names = missingProviders.map((p) => p.label).join(", ");
      return {
        severity: "warning",
        summary:
          missingProviders.length === 1
            ? `${names} key not configured`
            : `${missingProviders.length} metadata providers missing keys (${names})`,
      };
    }

    return null;
  }, [syncStatus, settingsData]);

  const go = (to: "/" | "/diary" | "/music" | "/settings") => {
    setOpenMobile(false);
    void navigate({ to });
  };

  const goLibrary = (section: LibrarySection) => {
    setOpenMobile(false);
    if (section === "music") {
      void navigate({ to: "/music" });
      return;
    }
    void navigate({
      to: "/library/$kind",
      params: { kind: KIND_TO_SLUG[section] },
    });
  };

  const settingsActive = pathname.startsWith("/settings");
  const liveMusic = nowPlaying?.music ?? null;
  const liveGame = nowPlaying?.game ?? null;

  return (
    <>
      <Sidebar side="left" collapsible="icon">
        <SidebarHeader>
          <Link
            to="/"
            onClick={() => setOpenMobile(false)}
            aria-label="Scrobbl"
            className="sidebar-brand flex items-center text-foreground hover:no-underline"
          >
            {isCollapsedDesktop ? (
              <ScrobblMark className="h-7 w-7 shrink-0" />
            ) : (
              <ScrobblLogo className="h-8 w-auto shrink-0" />
            )}
          </Link>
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
                      tooltip={item.label}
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

          {visibleLibraries.length > 0 ? (
            <SidebarGroup className="mt-5">
              <SidebarGroupLabel>Libraries</SidebarGroupLabel>
              {isCollapsedDesktop ? (
                <div
                  aria-hidden="true"
                  className="mx-2 mb-2 h-px bg-sidebar-border"
                />
              ) : null}
              <SidebarMenu>
                {visibleLibraries.map((section) => {
                  const targetPath = libraryPathForSection(section);
                  const exactMatch = pathname === targetPath;
                  const active = exactMatch || activeMedia === section;
                  const label = LIBRARY_SECTION_LABELS[section];
                  const accentVar = `var(--accent-${section})`;
                  return (
                    <SidebarMenuItem key={section}>
                      <SidebarMenuButton
                        tooltip={label}
                        aria-label={label}
                        aria-current={exactMatch ? "page" : undefined}
                        isActive={active}
                        onClick={() => goLibrary(section)}
                        style={
                          active
                            ? ({ "--nav-accent": accentVar } as CSSProperties)
                            : undefined
                        }
                      >
                        <KindIcon
                          kind={section}
                          size={18}
                          color={active ? accentVar : undefined}
                        />
                        <span>{label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroup>
          ) : null}
        </SidebarContent>

        <SidebarFooter>
          {/* Persistent Live Presence */}
          {liveMusic || liveGame ? (
            isCollapsedDesktop ? (
              <SidebarMenu className="mb-1">
                {liveMusic ? (
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      tooltip={`Now Playing: ${liveMusic.trackName} — ${liveMusic.artistName}`}
                      aria-label={`Now Playing: ${liveMusic.trackName}`}
                      onClick={() => go("/music")}
                      className="relative"
                    >
                      <HugeiconsIcon
                        icon={MusicNote01Icon}
                        size={18}
                        className="text-indigo-600 dark:text-indigo-400"
                      />
                      <span>Now Playing</span>
                      <span
                        aria-hidden="true"
                        className="sidebar-status-dot bg-indigo-500 animate-pulse"
                      />
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ) : null}
                {liveGame ? (
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      tooltip={`Playing on Steam: ${liveGame.gameName}`}
                      aria-label={`Playing on Steam: ${liveGame.gameName}`}
                      onClick={() => {
                        setOpenMobile(false);
                        if (liveGame.itemId) {
                          void navigate({
                            to: "/item/$id",
                            params: { id: liveGame.itemId },
                          });
                        } else {
                          void navigate({
                            to: "/library/$kind",
                            params: { kind: "games" },
                          });
                        }
                      }}
                      className="relative"
                    >
                      <HugeiconsIcon
                        icon={GameController01Icon}
                        size={18}
                        className="text-emerald-600 dark:text-emerald-400"
                      />
                      <span>Playing on Steam</span>
                      <span
                        aria-hidden="true"
                        className="sidebar-status-dot bg-emerald-500 animate-pulse"
                      />
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ) : null}
              </SidebarMenu>
            ) : (
              <NowPlayingStrip
                music={liveMusic}
                game={liveGame}
                variant="sidebar"
                className="mb-2"
                onNavigate={() => setOpenMobile(false)}
              />
            )
          ) : null}

          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                tooltip={
                  healthAttention
                    ? `Settings — ${healthAttention.summary}`
                    : "Settings"
                }
                aria-label={
                  healthAttention
                    ? `Settings (${healthAttention.summary})`
                    : "Settings"
                }
                aria-current={settingsActive ? "page" : undefined}
                isActive={settingsActive}
                onClick={() => go("/settings")}
                className="relative"
              >
                <HugeiconsIcon icon={Settings02Icon} size={18} />
                <span className="flex-1 truncate">Settings</span>
                {healthAttention ? (
                  isCollapsedDesktop ? (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "sidebar-status-dot",
                        healthAttention.severity === "error"
                          ? "bg-destructive"
                          : "bg-amber-500",
                      )}
                    />
                  ) : (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <span
                            role="status"
                            aria-label={healthAttention.summary}
                            className="inline-flex shrink-0 items-center justify-center p-1"
                          />
                        }
                      >
                        <span
                          className={cn(
                            "h-2 w-2 rounded-full",
                            healthAttention.severity === "error"
                              ? "bg-destructive"
                              : "bg-amber-500",
                          )}
                        />
                      </TooltipTrigger>
                      <TooltipContent side="right">
                        {healthAttention.summary}
                      </TooltipContent>
                    </Tooltip>
                  )
                ) : null}
              </SidebarMenuButton>
            </SidebarMenuItem>

            <SidebarMenuItem>
              <SidebarMenuButton
                className="sign-out-button"
                tooltip="Sign Out"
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
