import type { Metadata } from "next";
import { getPlayerState } from "@/lib/auth/state";
import { fetchUidRequests, type UidRequestRow } from "@/lib/account/queries";
import { formatDate, UID_STATUS_LABELS } from "@/lib/account/format";
import { DataRow, Panel, StatusPill } from "@/components/dashboard/Panel";
import { ProfileForm, RequestUidChangeForm, SetUidForm } from "@/components/account/ProfileForms";
import { FormAlert } from "@/components/auth/fields";

export const metadata: Metadata = { title: "My Profile" };

const requestTone: Record<UidRequestRow["status"], "live" | "blue" | "muted"> = {
  pending: "blue",
  approved: "blue",
  rejected: "live",
};

const UID_NOTICES: Record<string, string> = {
  saved: "Free Fire UID saved.",
  requested: "Request submitted. Your current UID stays active until an admin reviews it.",
};

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ uid?: string }> }) {
  const { uid: uidNotice } = await searchParams;
  const notice = uidNotice ? UID_NOTICES[uidNotice] : undefined;
  const state = await getPlayerState();
  if (state.status !== "ready") return null;
  const { profile, email } = state;
  const requests = await fetchUidRequests(profile.id);
  const pending = requests.find((r) => r.status === "pending");

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-4xl font-extrabold uppercase sm:text-5xl">My profile</h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-mist">
          Update the details other players and organisers see. Some details are permanent or need approval, and the page explains which.
        </p>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Panel id="player-information" eyebrow="Read only" title="Player information" className="xl:row-span-2">
          <dl>
            <DataRow label="Player ID (permanent)" value={<span className="tabular-nums">{profile.public_id}</span>} />
            <DataRow label="Email" value={email} />
            <DataRow label="Email verification" value="Verified" />
            <DataRow label="Account status" value={profile.account_status === "active" ? "Active" : "Suspended"} />
            <DataRow label="Account created" value={formatDate(profile.created_at)} />
            <DataRow label="Free Fire UID" value={profile.free_fire_uid ? <span className="tabular-nums">{profile.free_fire_uid}</span> : "Not set"} />
          </dl>
        </Panel>

        <Panel id="edit-profile" eyebrow="Editable" title="Edit profile">
          <ProfileForm
            defaults={{
              player_name: profile.player_name,
              free_fire_ign: profile.free_fire_ign,
              instagram_username: profile.instagram_username,
              kick_username: profile.kick_username,
            }}
          />
        </Panel>

        <Panel id="uid" eyebrow="Approval required" title="Free Fire UID" className="xl:col-span-1">
          {notice ? <div className="mb-5"><FormAlert status="success" message={notice} /></div> : null}
          {!profile.free_fire_uid ? (
            <div className="flex flex-col gap-5">
              <p className="text-[15px] leading-relaxed text-mist">
                Add your Free Fire UID once. After that, changes go through an admin review so tournament records stay accurate.
              </p>
              <SetUidForm />
            </div>
          ) : pending ? (
            <div className="flex flex-col gap-4">
              <StatusPill tone="blue">Change pending review</StatusPill>
              <p className="text-[15px] leading-relaxed text-mist">
                Your request to change to <span className="font-semibold text-paper tabular-nums">{pending.requested_uid}</span> is waiting for review.
                Your current UID <span className="font-semibold text-paper tabular-nums">{profile.free_fire_uid}</span> stays active until then.
              </p>
            </div>
          ) : (
            <RequestUidChangeForm currentUid={profile.free_fire_uid} />
          )}
        </Panel>

        <Panel id="uid-history" eyebrow="Requests" title="UID change history" className="xl:col-span-2">
          {requests.length === 0 ? (
            <p className="text-[15px] text-mist">No UID change requests yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {requests.map((r) => (
                <li key={r.id} className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-[15px] text-paper tabular-nums">
                      {r.previous_uid ?? "—"} <span className="text-muted">→</span> {r.requested_uid}
                    </p>
                    <p className="mt-1 text-sm text-muted">Requested {formatDate(r.created_at)}</p>
                  </div>
                  <StatusPill tone={requestTone[r.status]}>{UID_STATUS_LABELS[r.status]}</StatusPill>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
