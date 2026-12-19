import { Container } from "@/components/ui/Container";
import { Skeleton, TournamentCardSkeleton } from "@/components/ui/Skeleton";

export default function TournamentsLoading() {
  return (
    <>
      <section className="border-b border-line">
        <Container className="py-14 sm:py-20">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="mt-4 h-16 w-full max-w-xl sm:h-24" />
          <Skeleton className="mt-5 h-5 w-full max-w-lg" />
        </Container>
      </section>
      <section className="py-10 sm:py-14">
        <Container>
          <div className="flex flex-col gap-4 rounded-lg border border-line bg-panel/60 p-4 sm:p-5">
            <Skeleton className="h-12 w-full max-w-md" />
          </div>
          <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            <TournamentCardSkeleton />
            <TournamentCardSkeleton />
            <TournamentCardSkeleton />
          </div>
        </Container>
      </section>
    </>
  );
}
