import { cn } from "@/lib/cn";

/** Loading placeholder. Shimmer is disabled automatically under prefers-reduced-motion. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton rounded-md", className)} />;
}

export function TournamentCardSkeleton() {
  return (
    <div className="flex flex-col gap-5 rounded-lg border border-line bg-panel p-5 sm:p-6" role="status" aria-label="Loading tournaments">
      <div className="flex gap-2">
        <Skeleton className="h-7 w-16" />
        <Skeleton className="h-7 w-24" />
      </div>
      <Skeleton className="h-9 w-4/5" />
      <Skeleton className="h-9 w-3/5" />
      <div className="grid grid-cols-2 gap-4 border-t border-line pt-5">
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
      </div>
      <Skeleton className="mt-auto h-12 w-full" />
    </div>
  );
}
