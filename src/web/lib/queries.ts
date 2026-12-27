import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
      staleTime: 15_000,
    },
  },
});

export async function invalidateMediaQueries(
  qc: QueryClient,
  itemId?: string,
): Promise<void> {
  const tasks: Promise<unknown>[] = [
    qc.invalidateQueries({ queryKey: ["overview"] }),
    qc.invalidateQueries({ queryKey: ["diary"] }),
    qc.invalidateQueries({ queryKey: ["library"] }),
    qc.invalidateQueries({ queryKey: ["now-playing"] }),
    qc.invalidateQueries({ queryKey: ["ignored-items"] }),
    qc.invalidateQueries({ queryKey: ["settings"] }),
  ];
  if (itemId) {
    tasks.push(qc.invalidateQueries({ queryKey: ["item", itemId] }));
    tasks.push(qc.invalidateQueries({ queryKey: ["item-suggest", itemId] }));
  } else {
    tasks.push(qc.invalidateQueries({ queryKey: ["item"] }));
  }
  await Promise.all(tasks);
}
