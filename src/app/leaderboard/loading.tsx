import { Container } from "@/components/ui/Container";
import { Skeleton } from "@/components/ui/Skeleton";

export default function LeaderboardLoading() {
  return (
    <>
      <section className="border-b border-line">
        <Container className="py-14 sm:py-20">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="mt-4 h-16 w-72 sm:h-24" />
          <Skeleton className="mt-5 h-5 w-full max-w-lg" />
        </Container>
      </section>
      <section className="py-10 sm:py-14">
        <Container className="max-w-5xl">
          <Skeleton className="h-11 w-48" />
          <div className="mt-6 overflow-hidden rounded-lg border border-line bg-panel">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-5 w-20" />
            </div>
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="grid grid-cols-[3rem_1fr_auto] items-center gap-4 border-b border-line px-5 py-4 last:border-b-0">
                <Skeleton className="h-7 w-10" />
                <Skeleton className="h-6 w-2/3" />
                <Skeleton className="h-6 w-14" />
              </div>
            ))}
          </div>
        </Container>
      </section>
    </>
  );
}
