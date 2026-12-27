import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export function OverviewSkeleton() {
  return (
    <main className="page-shell space-y-4 sm:space-y-6" aria-busy="true">
      <section className="page-heading">
        <div className="space-y-2">
          <Skeleton className="h-8 w-36" />
          <Skeleton className="h-4 w-52" />
        </div>
        <Skeleton className="h-10 w-64 rounded-[var(--radius)]" />
      </section>

      <section className="kpi-strip">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div key={idx} className="kpi-cell">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-4 rounded" />
            </div>
            <div className="space-y-1.5">
              <Skeleton className="h-8 w-16" />
              <Skeleton className="h-3.5 w-24" />
            </div>
          </div>
        ))}
      </section>

      <Card className="gap-6 [--card-spacing:24px]">
        <CardHeader>
          <div className="space-y-2">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-44" />
          </div>
          <Skeleton className="h-4 w-64 hidden sm:block" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-[260px] w-full rounded-lg" />
        </CardContent>
      </Card>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
        <Card className="lg:col-span-7">
          <CardHeader>
            <div className="space-y-2">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-4 w-40" />
            </div>
            <Skeleton className="h-8 w-28 rounded-[10px]" />
          </CardHeader>
          <CardContent className="space-y-3">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="flex items-center gap-3">
                <Skeleton className="h-8 w-6 rounded" />
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="h-4 w-12" />
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <div className="space-y-2">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-4 w-36" />
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="space-y-2">
                <div className="flex justify-between gap-2">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-4 w-16" />
                </div>
                <Skeleton className="h-2 w-full rounded-full" />
              </div>
            ))}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}

export function DiaryListSkeleton() {
  return (
    <Card aria-busy="true">
      <CardContent className="space-y-6">
        {Array.from({ length: 2 }).map((_, dayIdx) => (
          <div key={dayIdx} className="space-y-2.5">
            <div className="flex items-center gap-2.5">
              <Skeleton className="h-3.5 w-24" />
              <div className="h-px flex-1 bg-border/70" />
            </div>
            <div className="space-y-2 pl-2.5">
              {Array.from({ length: 4 }).map((__, rowIdx) => (
                <div
                  key={rowIdx}
                  className="flex items-center justify-between gap-3 py-1"
                >
                  <div className="flex items-center gap-2.5 flex-1 min-w-0">
                    <Skeleton className="h-[34px] w-6 rounded shrink-0" />
                    <Skeleton className="h-4 w-48 max-w-full" />
                    <Skeleton className="h-3.5 w-12 hidden sm:block" />
                  </div>
                  <Skeleton className="h-4 w-12 shrink-0" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function LibraryGridSkeleton({ mode = "grid" }: { mode?: "grid" | "list" }) {
  if (mode === "list") {
    return (
      <Card aria-busy="true">
        <CardContent className="divide-y divide-border">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
            >
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <Skeleton className="h-11 w-8 rounded shrink-0" />
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-4 w-48 max-w-full" />
                  <Skeleton className="h-3.5 w-28" />
                </div>
              </div>
              <div className="space-y-1.5 text-right shrink-0">
                <Skeleton className="h-3.5 w-16 ml-auto" />
                <Skeleton className="h-3 w-12 ml-auto" />
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    );
  }

  return (
    <div
      className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4"
      aria-busy="true"
    >
      {Array.from({ length: 10 }).map((_, idx) => (
        <div
          key={idx}
          className="overflow-hidden rounded-[var(--panel-radius)] border border-border bg-card"
        >
          <Skeleton className="aspect-[2/3] w-full rounded-none" />
          <div className="px-3 py-2.5 space-y-1.5">
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function MusicSkeleton() {
  return (
    <main className="page-shell space-y-6" aria-busy="true">
      <div className="page-heading">
        <div className="space-y-2">
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-4 w-44" />
        </div>
        <Skeleton className="h-10 w-64 rounded-[var(--radius)]" />
      </div>

      <Card className="gap-6 [--card-spacing:24px]">
        <CardHeader>
          <div className="space-y-2">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-4 w-32" />
          </div>
        </CardHeader>
        <CardContent>
          <Skeleton className="h-[260px] w-full rounded-lg" />
        </CardContent>
      </Card>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {Array.from({ length: 3 }).map((_, col) => (
          <Card key={col}>
            <CardHeader>
              <div className="space-y-2">
                <Skeleton className="h-5 w-28" />
                <Skeleton className="h-4 w-36" />
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {Array.from({ length: 6 }).map((__, row) => (
                <div key={row} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-3.5 w-8" />
                  </div>
                  <Skeleton className="h-1.5 w-full rounded-full" />
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
      </section>

      <DiaryListSkeleton />
    </main>
  );
}

export function ItemDetailSkeleton() {
  return (
    <main className="page-shell space-y-6" aria-busy="true">
      <Skeleton className="h-8 w-32 rounded-[10px]" />

      <Card className="[--card-spacing:24px]">
        <div className="flex flex-col sm:flex-row gap-6">
          <Skeleton className="h-44 w-30 rounded-[6px] shrink-0" />
          <div className="flex-1 space-y-4">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <Skeleton className="h-5 w-16 rounded-md" />
                <Skeleton className="h-4 w-12" />
                <Skeleton className="h-4 w-20" />
              </div>
              <Skeleton className="h-8 w-72 max-w-full" />
              <Skeleton className="h-4 w-48" />
            </div>
            <Skeleton className="h-4 w-64" />
            <div className="flex flex-wrap gap-2.5 pt-1">
              <Skeleton className="h-10 w-32 rounded-[var(--radius)]" />
              <Skeleton className="h-10 w-32 rounded-[var(--radius)]" />
              <Skeleton className="h-10 w-24 rounded-[var(--radius)]" />
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader>
          <div className="space-y-2">
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-4 w-48" />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="space-y-2 py-2">
              <div className="flex items-center gap-2">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-5 w-16 rounded-md" />
              </div>
              <Skeleton className="h-12 w-full rounded-lg" />
            </div>
          ))}
        </CardContent>
      </Card>
    </main>
  );
}
