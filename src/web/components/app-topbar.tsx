import { Link } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  Moon02Icon,
  SidebarLeftIcon,
  Sun03Icon,
} from "@hugeicons/core-free-icons";
import { useActiveMediaSection } from "@/lib/active-media";
import { useQuickLog } from "@/lib/quick-log-context";
import { useTheme } from "@/lib/theme";
import { ScrobblLogo } from "./scrobbl-logo";
import { Button } from "./ui/button";
import { useSidebar } from "./ui/sidebar";

export function AppTopbar() {
  const { theme, toggleTheme } = useTheme();
  const { openQuickLog } = useQuickLog();
  const { toggleSidebar } = useSidebar();
  const activeMedia = useActiveMediaSection();

  const themeLabel =
    theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode";

  return (
    <header className="topbar sticky top-0 z-30">
      <div className="topbar-inner">
        <div className="flex items-center gap-2.5 min-w-0">
          <Button
            variant="outline"
            size="icon"
            className="sidebar-toggle-button"
            onClick={toggleSidebar}
            aria-label="Toggle Sidebar"
            title="Toggle Sidebar (Cmd+B)"
          >
            <HugeiconsIcon icon={SidebarLeftIcon} size={18} />
          </Button>
          <Link
            to="/"
            aria-label="Scrobbl"
            className="inline-flex md:hidden items-center text-foreground shrink-0 hover:no-underline"
          >
            <ScrobblLogo className="h-7 w-auto" />
          </Link>
        </div>

        <div className="flex items-center gap-2 min-w-0">
          <Button
            variant="default"
            className="hidden md:inline-flex control-sized px-4"
            onClick={() => openQuickLog()}
            title="Log Media (Shortcut: n or Cmd+K)"
          >
            <HugeiconsIcon icon={Add01Icon} size={16} />
            <span>Log</span>
            <kbd
              aria-hidden="true"
              className="m-0 inline-flex h-5 min-w-5 items-center justify-center rounded border border-primary-foreground/25 bg-primary-foreground/12 px-1.5 font-mono text-xs leading-none text-primary-foreground/85"
            >
              n
            </kbd>
          </Button>

          <Button
            variant="default"
            size="sm"
            className="inline-flex md:hidden h-9 px-3"
            onClick={() => openQuickLog()}
            aria-label="Log Media"
          >
            <HugeiconsIcon icon={Add01Icon} size={16} />
            <span>Log</span>
          </Button>

          <Button
            variant="outline"
            size="icon"
            className="theme-toggle"
            onClick={toggleTheme}
            aria-label={themeLabel}
            title={themeLabel}
          >
            <HugeiconsIcon
              icon={theme === "dark" ? Sun03Icon : Moon02Icon}
              size={18}
            />
          </Button>
        </div>
      </div>
      {activeMedia ? (
        <div
          aria-hidden="true"
          className="topbar-accent-line"
          style={{ backgroundColor: `var(--accent-${activeMedia})` }}
        />
      ) : null}
    </header>
  );
}
