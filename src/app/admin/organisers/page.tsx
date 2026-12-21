import type { Metadata } from "next";
import { formatIst } from "@/components/registration/display";
import { Panel } from "@/components/dashboard/Panel";
import { buttonClasses } from "@/components/ui/Button";
import { LoadError, PageHeader, inputClass } from "@/components/admin/AdminUi";
import { assignLegacyOwnerAction, createOrganiserAction, removeOrganiserAction, setOrganiserStatusAction } from "@/app/actions/admin-organisers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { firstParam, type SearchParams } from "@/lib/admin/filters";

export const metadata: Metadata = { title: "Organisers" };

interface LegacyTournamentRow {
  id: string;
  title: string;
  slug: string;
  status: string;
  format: string;
  entry_fee_type: string;
  starts_at: string | null;
}

interface OrganiserRow {
  id: string;
  profile_id: string;
  display_name: string;
  status: "active" | "suspended" | "removed";
  created_at: string;
  status_changed_at: string;
}

const NOTICES: Record<string, string> = {
  created: "Organiser approved. They can now sign in and manage their own tournaments.",
  suspended: "Organiser suspended. They can no longer change tournaments.",
  reinstated: "Organiser reinstated.",
  removed: "Organiser access removed. Their account is a player account again. Their past tournaments keep their organiser link on record.",
  owner_assigned: "Owner assigned. The tournament's organiser can now manage it. The assignment is recorded in the audit log.",
};

const ERRORS: Record<string, string> = {
  INVALID_PUBLIC_ID: "Enter the player's public ID exactly as it appears on their profile.",
  INVALID_NAME: "The organiser name must be between 2 and 60 characters.",
  PROFILE_NOT_FOUND: "No player account has that public ID.",
  PROFILE_NOT_ELIGIBLE: "That account is already an organiser or the Master Admin.",
  PROFILE_NOT_ACTIVE: "That account is suspended, so it cannot become an organiser.",
  PROFILE_NOT_VERIFIED: "That player has not verified their email yet.",
  SELF_ORGANISER_NOT_ALLOWED: "You already have a Master Admin organiser identity.",
  ORGANISER_NOT_FOUND: "That organiser could not be found.",
  ORGANISER_REMOVED: "That organiser has been removed. Approve the player again to restore access.",
  MASTER_ADMIN_IDENTITY: "The Master Admin's organiser identity cannot be removed. Suspend it instead if needed.",
  INVALID_STATUS: "That change is not allowed.",
  ADMIN_REQUIRED: "Your administrator access could not be confirmed. Sign in again and retry.",
  TOURNAMENT_ALREADY_OWNED: "This tournament already has an owner. Ownership is not reassigned from this page.",
  TOURNAMENT_NOT_FOUND: "That tournament could not be found. It may have been removed.",
  ORGANISER_NOT_ACTIVE: "That organiser is suspended or removed. Reinstate them before assigning a tournament.",
  OWNER_ASSIGNMENT_INCOMPLETE: "Confirm the owner decision before assigning. Nothing was changed.",
  NOT_CONFIGURED: "Supabase is not connected yet. Check the site setup.",
  UNEXPECTED: "The change could not be saved. Refresh the page and try again.",
};

const STATUS_LABEL: Record<OrganiserRow["status"], string> = { active: "Active", suspended: "Suspended", removed: "Removed" };

export default async function AdminOrganisersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const notice = NOTICES[firstParam(sp, "notice")];
  const error = ERRORS[firstParam(sp, "error")];

  const supabase = await createSupabaseServerClient();
  const { data, error: loadError } = await supabase
    .from("organisers")
    .select("id, profile_id, display_name, status, created_at, status_changed_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (loadError) return <LoadError message="Organisers could not be loaded right now. Refresh the page in a moment." />;
  const rows = (data ?? []) as OrganiserRow[];

  // Legacy tournaments: organiser_id IS NULL. Shown for review only; nothing is assigned until the Master Admin confirms.
  const { data: legacy, error: legacyError } = await supabase
    .from("tournaments")
    .select("id, title, slug, status, format, entry_fee_type, starts_at")
    .is("organiser_id", null)
    .order("created_at", { ascending: true })
    .limit(100);
  const legacyRows = legacyError ? null : ((legacy ?? []) as LegacyTournamentRow[]);
  const activeOrganisers = rows.filter((r) => r.status === "active");

  const profileIds = rows.map((r) => r.profile_id);
  const { data: profiles } = profileIds.length
    ? await supabase.from("profiles").select("id, public_id, player_name").in("id", profileIds)
    : { data: [] as { id: string; public_id: string; player_name: string | null }[] };
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Platform"
        title="Organisers"
        description="Organisers are approved by the Master Admin only. There is no public organiser sign-up. Suspending an organiser pauses their access without deleting their tournaments."
      />

      {notice ? (
        <div role="status" className="rounded-lg border border-blue/40 bg-blue/10 p-4 text-base text-paper">
          {notice}
        </div>
      ) : null}
      {error ? (
        <div role="alert" className="rounded-lg border border-live/50 bg-live/10 p-4 text-base text-paper">
          {error}
        </div>
      ) : null}

      <Panel id="approve-organiser" title="Approve an organiser" eyebrow="Create">
        <form action={createOrganiserAction} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label className="flex flex-col gap-2 text-sm text-mist">
            Player public ID
            <input name="public_id" required maxLength={40} autoComplete="off" className={inputClass} placeholder="e.g. TG-ABC123" />
          </label>
          <label className="flex flex-col gap-2 text-sm text-mist">
            Organiser name (shown to players)
            <input name="display_name" required minLength={2} maxLength={60} className={inputClass} />
          </label>
          <button type="submit" className={buttonClasses("primary")}>
            Approve organiser
          </button>
        </form>
        <p className="mt-4 text-sm text-muted">
          The player must already have a verified, active account. Their role changes to organiser when you approve them.
        </p>
      </Panel>

      <Panel id="legacy-owners" title="Tournaments without an owner" eyebrow={legacyRows ? `${legacyRows.length} unowned` : "Review"}>
        <p className="mb-4 text-sm text-muted">
          These tournaments were created before owners existed. No owner has been guessed. Review each one, then assign the organiser who runs it.
          Assigning changes only the owner: registrations, entry fees, results and the tournament details are not touched.
        </p>
        {legacyError ? (
          <p role="alert" className="text-live">Unowned tournaments could not be loaded. Refresh the page in a moment.</p>
        ) : !legacyRows || legacyRows.length === 0 ? (
          <p className="text-mist">No tournaments are waiting for an owner.</p>
        ) : activeOrganisers.length === 0 ? (
          <p className="text-mist">Approve an active organiser first, then assign these tournaments.</p>
        ) : (
          <ul className="flex flex-col gap-4">
            {legacyRows.map((t) => (
              <li key={t.id} className="rounded-lg border border-line p-4">
                <div className="grid gap-2 text-sm text-mist sm:grid-cols-2">
                  <p className="text-paper">
                    <span className="font-semibold">{t.title}</span> <span className="text-muted">({t.slug})</span>
                  </p>
                  <p>Status: {t.status} · Format: {t.format} · Fee type: {t.entry_fee_type}</p>
                  <p>Starts: {t.starts_at ? formatIst(t.starts_at) ?? t.starts_at : "not set"}</p>
                  <p>
                    <a className="underline" href={`/admin/tournaments/${t.id}`}>Open tournament details</a>
                  </p>
                </div>
                <form action={assignLegacyOwnerAction} className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                  <input type="hidden" name="tournament_id" value={t.id} />
                  <label className="flex flex-col gap-2 text-sm text-mist">
                    Owner (active organiser)
                    <select name="organiser_id" required className={inputClass} defaultValue="">
                      <option value="" disabled>Choose an organiser</option>
                      {activeOrganisers.map((o) => (
                        <option key={o.id} value={o.id}>{o.display_name}</option>
                      ))}
                    </select>
                  </label>
                  <button type="submit" className={buttonClasses("secondary")}>Assign owner</button>
                  <label className="flex items-center gap-2 text-sm text-mist sm:col-span-2">
                    <input type="checkbox" name="confirm_owner" value="yes" required className="h-4 w-4" />
                    I have checked this tournament and chosen the organiser who runs it.
                  </label>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel id="organiser-list" title="Organisers" eyebrow={`${rows.length} on record`}>
        {rows.length === 0 ? (
          <p className="text-mist">No organisers yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-line font-display text-xs font-bold uppercase tracking-[0.14em] text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2">Organiser</th>
                  <th scope="col" className="px-3 py-2">Player ID</th>
                  <th scope="col" className="px-3 py-2">Status</th>
                  <th scope="col" className="px-3 py-2">Changed</th>
                  <th scope="col" className="px-3 py-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const p = byId.get(r.profile_id);
                  return (
                    <tr key={r.id} className="border-b border-line last:border-0">
                      <td className="px-3 py-3 text-paper">{r.display_name}</td>
                      <td className="px-3 py-3 text-mist">{p?.public_id ?? "-"}</td>
                      <td className="px-3 py-3 text-mist">{STATUS_LABEL[r.status]}</td>
                      <td className="px-3 py-3 text-mist">{formatIst(r.status_changed_at) ?? ""}</td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-2">
                          {r.status === "active" ? (
                            <form action={setOrganiserStatusAction}>
                              <input type="hidden" name="organiser_id" value={r.id} />
                              <input type="hidden" name="status" value="suspended" />
                              <button type="submit" className={buttonClasses("secondary")}>Suspend</button>
                            </form>
                          ) : null}
                          {r.status === "suspended" ? (
                            <form action={setOrganiserStatusAction}>
                              <input type="hidden" name="organiser_id" value={r.id} />
                              <input type="hidden" name="status" value="active" />
                              <button type="submit" className={buttonClasses("secondary")}>Reinstate</button>
                            </form>
                          ) : null}
                          {r.status !== "removed" ? (
                            <form action={removeOrganiserAction}>
                              <input type="hidden" name="organiser_id" value={r.id} />
                              <button type="submit" className={buttonClasses("ghost")}>Remove access</button>
                            </form>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
