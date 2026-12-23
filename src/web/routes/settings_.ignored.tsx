import { createFileRoute } from "@tanstack/react-router";
import { IgnoredItemsPage } from "@/features/settings/ignored-items-page";

export const Route = createFileRoute("/settings_/ignored")({
  component: IgnoredItemsPage,
});
