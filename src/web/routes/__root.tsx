import { useQuery } from "@tanstack/react-query";
import {
  createRootRoute,
  Outlet,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { fetchAuthStatus } from "@/lib/api";
import {
  labelForPathname,
  NavHistoryContext,
  type PreviousRouteInfo,
} from "@/lib/nav-history";
import { QuickLogProvider, useQuickLog } from "@/lib/quick-log-context";
import { ThemeProvider } from "@/lib/theme";
import { AppSidebar } from "@/components/app-sidebar";
import { AppTopbar } from "@/components/app-topbar";
import { QuickLogModal } from "@/components/quick-log-modal";
import { ScrobblMark } from "@/components/scrobbl-logo";
import { SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";

function readInitialSidebarOpen(): boolean {
  if (typeof document === "undefined") return true;
  const match = document.cookie
    .split("; ")
    .find((entry) => entry.startsWith("sidebar_state="));
  if (!match) return true;
  return match.slice("sidebar_state=".length) !== "false";
}

function AuthenticatedShell() {
  const { openQuickLog, isOpen } = useQuickLog();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [initialSidebarOpen] = useState(readInitialSidebarOpen);

  const lastPathnameRef = useRef<string>(pathname);
  const [previousRoute, setPreviousRoute] = useState<PreviousRouteInfo | null>(
    null,
  );

  useEffect(() => {
    const prev = lastPathnameRef.current;
    if (prev !== pathname) {
      const label = labelForPathname(prev);
      if (label) {
        setPreviousRoute({ pathname: prev, label });
      }
      lastPathnameRef.current = pathname;
    }
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        openQuickLog();
        return;
      }
      if (isOpen || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        openQuickLog();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, openQuickLog]);

  return (
    <NavHistoryContext.Provider value={previousRoute}>
      <TooltipProvider>
        <SidebarProvider defaultOpen={initialSidebarOpen} className="app-shell">
          <AppSidebar />
          <div className="main-area flex min-w-0 flex-1 flex-col">
            <AppTopbar />
            <div className="flex-1">
              <Outlet />
            </div>
          </div>
          <QuickLogModal />
        </SidebarProvider>
      </TooltipProvider>
    </NavHistoryContext.Provider>
  );
}

function RootLayout() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const { data, isLoading } = useQuery({
    queryKey: ["auth", "me"],
    queryFn: fetchAuthStatus,
  });

  useEffect(() => {
    if (isLoading) return;
    if (!data?.authenticated && pathname !== "/login") {
      void navigate({ to: "/login", replace: true });
    } else if (data?.authenticated && pathname === "/login") {
      void navigate({ to: "/", replace: true });
    }
  }, [data?.authenticated, isLoading, navigate, pathname]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-muted-foreground">
        <ScrobblMark className="h-9 w-9 animate-pulse opacity-60" />
        <span className="sr-only">Loading…</span>
      </div>
    );
  }

  const isAuthenticated = Boolean(data?.authenticated);
  const isLoginRoute = pathname === "/login";

  return (
    <ThemeProvider>
      <QuickLogProvider>
        {isLoginRoute ? (
          isAuthenticated ? null : <Outlet />
        ) : !isAuthenticated ? (
          <div className="loading-state min-h-screen">
            Redirecting to sign in…
          </div>
        ) : (
          <AuthenticatedShell />
        )}
      </QuickLogProvider>
    </ThemeProvider>
  );
}

export const Route = createRootRoute({
  component: RootLayout,
});
