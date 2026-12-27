import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "@/features/settings/settings-page";

export const SETTINGS_TABS = [
  "integrations",
  "api",
  "visibility",
  "data",
  "general",
] as const;

export type SettingsTab = (typeof SETTINGS_TABS)[number];

export type SettingsSearch = {
  tab?: SettingsTab;
};

function isSettingsTab(value: unknown): value is SettingsTab {
  return (
    typeof value === "string" &&
    (SETTINGS_TABS as readonly string[]).includes(value)
  );
}

export const Route = createFileRoute("/settings")({
  validateSearch: (search: Record<string, unknown>): SettingsSearch => ({
    tab: isSettingsTab(search.tab) ? search.tab : undefined,
  }),
  component: SettingsPage,
});
