import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  LIBRARY_SECTIONS,
  type LibrarySection,
  type ProfileSettings,
} from "../../../shared/types";
import { updateSettings } from "@/lib/api";
import { MEDIA_KIND_COLORS } from "@/lib/format";
import { LIBRARY_SECTION_LABELS } from "@/lib/library-routes";
import { invalidateMediaQueries } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { KindIcon } from "@/components/media-poster";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { IgnoredItemsSection } from "./ignored-items-section";

export function VisibilityTab({
  settings,
  isLoading,
}: {
  settings?: {
    profile: ProfileSettings;
    ignoredCount: number;
  };
  isLoading: boolean;
}) {
  const queryClient = useQueryClient();

  const toggleHideIgnored = useMutation({
    mutationFn: (hideIgnoredItems: boolean) =>
      updateSettings({ hideIgnoredItems }),
    onSuccess: async () => {
      await invalidateMediaQueries(queryClient);
    },
  });

  const updateVisibleLibraries = useMutation({
    mutationFn: (visibleLibraries: LibrarySection[]) =>
      updateSettings({ visibleLibraries }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
  });

  const visibleLibraries = settings?.profile.visibleLibraries ?? [
    ...LIBRARY_SECTIONS,
  ];

  const handleToggleLibrary = (section: LibrarySection, enabled: boolean) => {
    const next = enabled
      ? LIBRARY_SECTIONS.filter(
          (s) => visibleLibraries.includes(s) || s === section,
        )
      : visibleLibraries.filter((s) => s !== section);
    updateVisibleLibraries.mutate(next);
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Sidebar Libraries</CardTitle>
            <CardDescription>
              Choose which media library pages appear in the sidebar
            </CardDescription>
          </div>
          <Badge variant="outline" className="tabular-nums">
            {visibleLibraries.length} of {LIBRARY_SECTIONS.length} shown
          </Badge>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {LIBRARY_SECTIONS.map((section) => {
              const checked = visibleLibraries.includes(section);
              return (
                <label
                  key={section}
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-[var(--radius)] border px-3.5 py-3 cursor-pointer select-none transition-colors",
                    checked
                      ? "border-border bg-background"
                      : "border-border/60 bg-background/50 opacity-75 hover:opacity-100",
                  )}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={cn(
                        "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border",
                        MEDIA_KIND_COLORS[section].badge,
                      )}
                    >
                      <KindIcon kind={section} size={14} />
                    </span>
                    <span className="text-sm font-medium text-foreground truncate">
                      {LIBRARY_SECTION_LABELS[section]}
                    </span>
                  </span>
                  <Checkbox
                    checked={checked}
                    disabled={isLoading || updateVisibleLibraries.isPending}
                    onCheckedChange={(next) =>
                      handleToggleLibrary(section, Boolean(next))
                    }
                  />
                </label>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Visibility Rules</CardTitle>
            <CardDescription>
              Keep logging specific titles privately while excluding them from
              public endpoints and views
            </CardDescription>
          </div>
          {settings ? (
            <Badge variant="outline" className="tabular-nums">
              {settings.ignoredCount} ignored
            </Badge>
          ) : null}
        </CardHeader>
        <CardContent>
          <div className="rounded-[var(--radius)] border border-border bg-background p-4">
            <label className="flex items-start gap-3 cursor-pointer select-none">
              <Checkbox
                checked={Boolean(settings?.profile.hideIgnoredItems)}
                disabled={isLoading || toggleHideIgnored.isPending}
                onCheckedChange={(checked) =>
                  toggleHideIgnored.mutate(Boolean(checked))
                }
                className="mt-0.5"
              />
              <span className="space-y-1">
                <span className="block text-sm font-medium text-foreground">
                  Hide ignored items across all views
                </span>
                <span className="block text-sm text-muted-foreground leading-relaxed">
                  Hide ignored media items from Overview, Diary, and Now
                  Playing. Ignored items are always hidden from the public Read
                  API and feeds while still being logged in the background.
                </span>
              </span>
            </label>
          </div>
        </CardContent>
      </Card>

      <IgnoredItemsSection />
    </div>
  );
}
