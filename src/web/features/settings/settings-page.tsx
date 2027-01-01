import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useMemo } from "react";
import type { SettingsTab } from "@/routes/settings";
import { fetchSettings, fetchSyncStatus } from "@/lib/api";
import { cn } from "@/lib/utils";
import { ApiTab } from "./api-tab";
import { DataSystemTab } from "./data-system-tab";
import { GeneralTab } from "./general-tab";
import { IntegrationsTab } from "./integrations-tab";
import { VisibilityTab } from "./visibility-tab";

const TAB_ITEMS: Array<{ id: SettingsTab; label: string }> = [
  { id: "integrations", label: "Integrations" },
  { id: "api", label: "API & Scrobbling" },
  { id: "visibility", label: "Visibility" },
  { id: "data", label: "Data & System" },
  { id: "general", label: "General" },
];

export function SettingsPage() {
  const search = useSearch({ from: "/settings" });
  const navigate = useNavigate({ from: "/settings" });
  const activeTab: SettingsTab = search.tab ?? "integrations";

  const setActiveTab = (next: SettingsTab) => {
    void navigate({
      search: (prev) => ({
        ...prev,
        tab: next === "integrations" ? undefined : next,
      }),
      replace: true,
    });
  };

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://scrobbl.example.com";

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: fetchSettings,
  });
  const syncQuery = useQuery({
    queryKey: ["sync-status"],
    queryFn: fetchSyncStatus,
  });

  const integrationsAttention = useMemo<"error" | "warning" | null>(() => {
    if (
      syncQuery.data?.epic.needsReconnect ||
      syncQuery.data?.epic.lastError ||
      syncQuery.data?.steam.lastError
    ) {
      return "error";
    }
    const hasMissingProvider = (settingsQuery.data?.providers ?? []).some(
      (p) => !p.configured,
    );
    return hasMissingProvider ? "warning" : null;
  }, [syncQuery.data, settingsQuery.data?.providers]);

  const ignoredCount = settingsQuery.data?.ignoredCount ?? 0;

  return (
    <main className="page-shell space-y-6">
      <div className="page-heading">
        <div>
          <h1>Settings</h1>
          <p>
            Integrations, scrobbling, visibility rules, backups, and instance
            preferences.
          </p>
        </div>
      </div>

      {/* Horizontal Settings Sub-Navigation */}
      <nav
        aria-label="Settings sections"
        className="flex items-center gap-1.5 overflow-x-auto border-b border-border pb-3 -mx-1 px-1"
      >
        {TAB_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => setActiveTab(item.id)}
              className={cn(
                "inline-flex shrink-0 items-center gap-2 rounded-[var(--radius)] px-3.5 py-2 text-sm transition-colors whitespace-nowrap cursor-pointer",
                active
                  ? "bg-secondary text-foreground font-semibold"
                  : "font-medium text-muted-foreground hover:bg-secondary/65 hover:text-foreground",
              )}
            >
              <span>{item.label}</span>
              {item.id === "integrations" && integrationsAttention ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-2 w-2 rounded-full",
                    integrationsAttention === "error"
                      ? "bg-destructive"
                      : "bg-amber-500",
                  )}
                />
              ) : null}
              {item.id === "visibility" && ignoredCount > 0 ? (
                <span className="rounded-full bg-background/80 border border-border px-1.5 py-px text-xs font-medium text-muted-foreground tabular-nums leading-tight">
                  {ignoredCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      {activeTab === "integrations" ? (
        <IntegrationsTab
          syncStatus={syncQuery.data}
          providers={settingsQuery.data?.providers ?? []}
        />
      ) : null}

      {activeTab === "api" ? <ApiTab origin={origin} /> : null}

      {activeTab === "visibility" ? (
        <VisibilityTab
          settings={settingsQuery.data}
          isLoading={settingsQuery.isLoading}
        />
      ) : null}

      {activeTab === "data" ? (
        <DataSystemTab
          instance={settingsQuery.data?.instance}
          syncStatus={syncQuery.data}
        />
      ) : null}

      {activeTab === "general" ? (
        <GeneralTab profile={settingsQuery.data?.profile} />
      ) : null}
    </main>
  );
}
