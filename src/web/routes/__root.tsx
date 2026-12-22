import { useQuery } from "@tanstack/react-query";
import {
  createRootRoute,
  Outlet,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { useEffect } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon } from "@hugeicons/core-free-icons";
import { fetchAuthStatus } from "@/lib/api";
import { QuickLogProvider, useQuickLog } from "@/lib/quick-log-context";
import { ThemeProvider } from "@/lib/theme";
import { MobileSidebar } from "@/components/mobile-sidebar";
import { NavHeader } from "@/components/nav-header";
import { QuickLogModal } from "@/components/quick-log-modal";
import { Button } from "@/components/ui/button";
import { SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";

function AuthenticatedShell() {
  const { openQuickLog, isOpen } = useQuickLog();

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
    <TooltipProvider>
      <SidebarProvider className="flex-col min-h-screen">
        <MobileSidebar />
        <NavHeader />
        <div className="flex-1">
          <Outlet />
        </div>
        {!isOpen ? (
          <Button
            variant="default"
            onClick={() => openQuickLog()}
            aria-label="Log media"
            className="mobile-log-fab md:hidden"
          >
            <HugeiconsIcon icon={Add01Icon} size={20} />
            <span>Log</span>
          </Button>
        ) : null}
        <QuickLogModal />
      </SidebarProvider>
    </TooltipProvider>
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
    return <div className="loading-state min-h-screen">Loading…</div>;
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
