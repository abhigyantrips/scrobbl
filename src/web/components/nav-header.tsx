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
    <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex items-center gap-6 min-w-0">
          <Link
            to="/"
            className="font-serif text-xl font-medium tracking-tight shrink-0"
          >
            scrobbl
          </Link>

          <nav className="flex items-center gap-1 overflow-x-auto">
            {NAV_ITEMS.map((item) => {
              const active =
                item.to === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={cn(
                    "rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap",
                    active
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <HeaderNowPlayingPill
            music={nowPlaying?.music ?? null}
            game={nowPlaying?.game ?? null}
          />

          <Button
            size="sm"
            onClick={() => openQuickLog()}
            title="Log media (Shortcut: n or Cmd+K)"
          >
            <HugeiconsIcon icon={Add01Icon} size={15} />
            <span>Log</span>
          </Button>

          <Button
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            aria-label={
              theme === "dark" ? "Switch to light theme" : "Switch to dark theme"
            }
            title={
              theme === "dark" ? "Switch to light theme" : "Switch to dark theme"
            }
          >
            <HugeiconsIcon
              icon={theme === "dark" ? Sun03Icon : Moon02Icon}
              size={16}
            />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => logout.mutate()}
            disabled={logout.isPending}
            aria-label="Sign out"
            title="Sign out"
          >
            <HugeiconsIcon icon={Logout01Icon} size={16} />
          </Button>
        </div>
      </div>
    </header>
  );
}
