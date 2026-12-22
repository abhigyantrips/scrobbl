import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  Logout01Icon,
  Moon02Icon,
  Sun03Icon,
} from "@hugeicons/core-free-icons";
import { fetchNowPlaying, logoutAdmin } from "@/lib/api";
import { useQuickLog } from "@/lib/quick-log-context";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { HeaderNowPlayingPill } from "./now-playing-bar";
import { ScrobblLogo } from "./scrobbl-logo";
import { Button } from "./ui/button";

const NAV_ITEMS = [
  { to: "/", label: "Overview" },
  { to: "/diary", label: "Diary" },
  { to: "/music", label: "Music" },
  { to: "/settings", label: "Settings" },
] as const;

export function NavHeader() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { theme, toggleTheme } = useTheme();
  const { openQuickLog } = useQuickLog();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const { data: nowPlaying } = useQuery({
    queryKey: ["now-playing"],
    queryFn: fetchNowPlaying,
    refetchInterval: 30_000,
  });

  const logout = useMutation({
    mutationFn: logoutAdmin,
    onSuccess: async () => {
      queryClient.clear();
      await queryClient.invalidateQueries({ queryKey: ["auth", "me"] });
      void navigate({ to: "/login", replace: true });
    },
  });

  return (
    <header className="topbar sticky top-0 z-40">
      <div className="mx-auto flex flex-wrap md:grid md:grid-cols-[1fr_auto_1fr] min-h-[70px] max-w-[1200px] items-center justify-between gap-x-4 gap-y-2.5 px-4 py-2.5 sm:px-6 lg:px-8 md:py-0">
        <div className="flex items-center justify-start min-w-0">
          <Link
            to="/"
            aria-label="Scrobbl."
            className="inline-flex items-center text-foreground shrink-0 hover:no-underline"
          >
            <ScrobblLogo className="h-9 w-auto" />
          </Link>
        </div>

        <nav className="order-3 flex w-full items-center justify-center gap-1 overflow-x-auto md:order-none md:w-auto">
          {NAV_ITEMS.map((item) => {
            const active =
              item.to === "/"
                ? pathname === "/"
                : pathname.startsWith(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "rounded-[var(--radius)] px-3.5 py-2 text-sm transition-colors whitespace-nowrap hover:no-underline",
                  active
                    ? "bg-secondary text-foreground font-semibold"
                    : "font-medium text-muted-foreground hover:text-foreground hover:bg-secondary/65",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center justify-end gap-2 min-w-0">
          <HeaderNowPlayingPill
            music={nowPlaying?.music ?? null}
            game={nowPlaying?.game ?? null}
          />

          <Button
            variant="default"
            className="hidden md:inline-flex control-sized px-4"
            onClick={() => openQuickLog()}
            title="Log media (Shortcut: n or Cmd+K)"
          >
            <HugeiconsIcon icon={Add01Icon} size={16} />
            <span>Log</span>
            <pre
              aria-hidden="true"
              className="m-0 inline-flex h-5 min-w-5 items-center justify-center rounded border border-primary-foreground/25 bg-primary-foreground/12 px-1.5 font-mono text-xs leading-none text-primary-foreground/85"
            >
              n
            </pre>
          </Button>

          <Button
            variant="outline"
            size="icon"
            className="theme-toggle"
            onClick={toggleTheme}
            aria-label={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            title={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
          >
            <HugeiconsIcon
              icon={theme === "dark" ? Sun03Icon : Moon02Icon}
              size={18}
            />
          </Button>

          <Button
            variant="outline"
            size="icon"
            className="control-sized sign-out-button"
            onClick={() => logout.mutate()}
            disabled={logout.isPending}
            aria-label="Sign out"
            title="Sign out"
          >
            <HugeiconsIcon icon={Logout01Icon} size={17} />
          </Button>
        </div>
      </div>
    </header>
  );
}
