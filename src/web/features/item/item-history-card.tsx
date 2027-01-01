import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Delete02Icon,
  Edit02Icon,
  MoreHorizontalIcon,
  StarIcon,
} from "@hugeicons/core-free-icons";
import { useState } from "react";
import type { ConsumptionLog, MediaItem } from "../../../shared/types";
import { deleteLog } from "@/lib/api";
import {
  formatDiaryDayHeading,
  formatLogUnit,
  formatSourceLabel,
  MEDIA_KIND_COLORS,
} from "@/lib/format";
import { invalidateMediaQueries } from "@/lib/queries";
import { Empty } from "@/components/empty";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

function HistoryRowMenu({
  onEdit,
  onDelete,
}: {
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost"
            className="h-7 w-7 text-muted-foreground opacity-75 sm:opacity-45 sm:group-hover:opacity-100 focus-visible:opacity-100 data-[popup-open]:opacity-100 transition-opacity"
            title="Entry actions"
            aria-label="Entry actions"
          />
        }
      >
        <HugeiconsIcon icon={MoreHorizontalIcon} size={15} />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-36 p-1.5 gap-0.5">
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onEdit();
          }}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-foreground transition-colors hover:bg-secondary cursor-pointer"
        >
          <HugeiconsIcon
            icon={Edit02Icon}
            size={14}
            className="text-muted-foreground"
          />
          <span>Edit</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onDelete();
          }}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-destructive transition-colors hover:bg-destructive/10 cursor-pointer"
        >
          <HugeiconsIcon icon={Delete02Icon} size={14} />
          <span>Delete</span>
        </button>
      </PopoverContent>
    </Popover>
  );
}

export function ItemHistoryCard({
  item,
  logs,
  onEditLog,
}: {
  item: MediaItem;
  logs: ConsumptionLog[];
  onEditLog: (log: ConsumptionLog) => void;
}) {
  const queryClient = useQueryClient();
  const [logToDelete, setLogToDelete] = useState<ConsumptionLog | null>(null);

  const deleteMutation = useMutation({
    mutationFn: (logId: string) => deleteLog(logId),
    onSuccess: async () => {
      setLogToDelete(null);
      await invalidateMediaQueries(queryClient, item.id);
    },
  });

  return (
    <>
      <Card>
        <CardHeader>
          <div>
            <CardTitle>History ({logs.length})</CardTitle>
            <CardDescription>All logged sessions for this title</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {logs.length === 0 ? (
            <Empty text="No entries logged yet for this title." />
          ) : (
            <ul className="divide-y divide-border">
              {logs.map((log) => {
                const sourceLabel = formatSourceLabel(log.source);
                return (
                  <li
                    key={log.id}
                    className="group py-4 first:pt-0 last:pb-0 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-muted-foreground tabular-nums">
                          {formatDiaryDayHeading(log.loggedDate)}
                        </span>
                        <Badge className={MEDIA_KIND_COLORS[log.kind].badge}>
                          {formatLogUnit(log)}
                        </Badge>
                        {log.rating != null ? (
                          <Badge
                            variant="outline"
                            className="text-amber-600 dark:text-amber-400"
                          >
                            <HugeiconsIcon icon={StarIcon} size={13} />
                            {log.rating}
                          </Badge>
                        ) : null}
                        {sourceLabel ? (
                          <Badge variant="outline">{sourceLabel}</Badge>
                        ) : null}
                      </div>

                      <HistoryRowMenu
                        onEdit={() => onEditLog(log)}
                        onDelete={() => setLogToDelete(log)}
                      />
                    </div>

                    {log.tags.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {log.tags.map((tag) => (
                          <Link
                            key={tag}
                            to="/diary"
                            search={{ kind: item.kind, tag }}
                            className="rounded-md bg-secondary px-2 py-0.5 text-xs text-secondary-foreground hover:bg-[var(--control-hover)] transition-colors hover:no-underline"
                          >
                            #{tag}
                          </Link>
                        ))}
                      </div>
                    ) : null}

                    {log.note ? (
                      <div className="rounded-lg border border-border/75 bg-background px-3.5 py-2.5">
                        <p className="text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed">
                          {log.note}
                        </p>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <AlertDialog
        open={Boolean(logToDelete)}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) setLogToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete log entry?</AlertDialogTitle>
            <AlertDialogDescription>
              {logToDelete ? (
                <>
                  Remove {formatLogUnit(logToDelete)} logged on{" "}
                  {formatDiaryDayHeading(logToDelete.loggedDate)}? This cannot
                  be undone.
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (logToDelete) {
                  deleteMutation.mutate(logToDelete.id);
                }
              }}
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete Entry"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
