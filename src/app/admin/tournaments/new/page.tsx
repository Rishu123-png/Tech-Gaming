import type { Metadata } from "next";
import Link from "next/link";
import { TournamentForm } from "@/components/admin/TournamentForm";
import { PageHeader } from "@/components/admin/AdminUi";
import { Panel } from "@/components/dashboard/Panel";

export const metadata: Metadata = { title: "Create tournament" };

export default function CreateTournamentPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Tournament management"
        title="Create tournament"
        description="New tournaments start as drafts unless you choose another status. Drafts are hidden from players. Dates are in IST."
      />
      <Panel id="create-tournament" title="Tournament details" eyebrow="Step 1 of 1">
        <TournamentForm
          mode="create"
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
        Changes to an existing tournament are made from its <Link href="/admin/tournaments" className="font-semibold text-blue underline-offset-4 hover:underline">detail page</Link>.
      </p>
    </div>
  );
}
