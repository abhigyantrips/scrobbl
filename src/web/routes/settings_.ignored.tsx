import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/settings_/ignored")({
  beforeLoad: () => {
    throw redirect({
      to: "/settings",
      search: { tab: "visibility" },
      replace: true,
    });
  },
});
