import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCanGoBack, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { fetchItemDetail, updateMediaItem } from "@/lib/api";
import { usePreviousRoute } from "@/lib/nav-history";
import { invalidateMediaQueries } from "@/lib/queries";
import { useQuickLog } from "@/lib/quick-log-context";
import { BackButton, PageLink } from "@/components/page-link";
import { ItemDetailSkeleton } from "@/components/page-skeletons";
import { ItemEditDialog } from "./item-edit-dialog";
import { ItemHero } from "./item-hero";
import { ItemHistoryCard } from "./item-history-card";

export function ItemDetailPage({ itemId }: { itemId: string }) {
  const { openQuickLog } = useQuickLog();
  const queryClient = useQueryClient();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const previousRoute = usePreviousRoute();
  const [editItemOpen, setEditItemOpen] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ["item", itemId],
    queryFn: () => fetchItemDetail(itemId),
  });

  const toggleIgnoreMutation = useMutation({
    mutationFn: (ignored: boolean) => updateMediaItem(itemId, { ignored }),
    onSuccess: async () => {
      await invalidateMediaQueries(queryClient, itemId);
    },
  });

  const backControl = canGoBack ? (
    <BackButton onClick={() => router.history.back()}>
      {previousRoute ? `Back to ${previousRoute.label}` : "Back"}
    </BackButton>
  ) : (
    <PageLink to="/diary" variant="back">
      Back to Diary
    </PageLink>
  );

  if (isLoading) {
    return <ItemDetailSkeleton />;
  }

  if (error || !data) {
    return (
      <main className="page-shell space-y-4">
        {backControl}
        <div className="error-banner" role="alert">
          {error instanceof Error ? error.message : "Item not found"}
        </div>
      </main>
    );
  }

  return (
    <main className="page-shell space-y-6">
      {backControl}

      <ItemHero
        data={data}
        onLogAnother={() => openQuickLog({ presetItem: data.item })}
        onEditMetadata={() => setEditItemOpen(true)}
        onToggleIgnore={() => toggleIgnoreMutation.mutate(!data.item.ignored)}
        togglingIgnore={toggleIgnoreMutation.isPending}
      />

      <ItemHistoryCard
        item={data.item}
        logs={data.logs}
        onEditLog={(log) => openQuickLog({ editLog: { ...log, item: data.item } })}
      />

      <ItemEditDialog
        open={editItemOpen}
        onOpenChange={setEditItemOpen}
        data={data}
      />
    </main>
  );
}
