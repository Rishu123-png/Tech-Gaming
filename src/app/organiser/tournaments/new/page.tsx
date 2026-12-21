import type { Metadata } from "next";
import Link from "next/link";
import { TournamentForm } from "@/components/admin/TournamentForm";
import { PageHeader } from "@/components/admin/AdminUi";
import { Panel } from "@/components/dashboard/Panel";

export const metadata: Metadata = { title: "Create tournament" };

export default function OrganiserCreateTournamentPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Organiser"
        title="Create tournament"
        description="The new tournament is linked to your organiser account. It starts as a draft unless you choose another status. Dates are in IST."
      />
      <Panel id="create-tournament" title="Tournament details" eyebrow="Step 1 of 1">
        <TournamentForm
          mode="create"
          scope="organiser"
          defaults={{
            title: "",
            slug: "",
            format: "solo",
            status: "draft",
            starts_at: "",
            ends_at: "",
            registration_deadline: "",
          }}
        />
      </Panel>
      <p className="text-sm text-muted">
        Back to <Link href="/organiser" className="font-semibold text-blue underline-offset-4 hover:underline">my tournaments</Link>.
      </p>
    </div>
  );
}
