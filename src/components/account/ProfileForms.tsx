"use client";

import { AuthForm } from "@/components/auth/AuthForm";
import { SubmitButton, TextField } from "@/components/auth/fields";
import { requestUidChangeAction, setInitialUidAction, updateProfileAction } from "@/app/actions/account";
import { profileSchema, setUidSchema, uidChangeSchema } from "@/lib/account/validation";

export interface ProfileDefaults {
  player_name: string | null;
  free_fire_ign: string | null;
  instagram_username: string | null;
  kick_username: string | null;
}

export function ProfileForm({ defaults }: { defaults: ProfileDefaults }) {
  return (
    <AuthForm action={updateProfileAction} schema={profileSchema} className="flex flex-col gap-5">
      {({ errors, values }) => (
        <>
          <div className="grid gap-5 md:grid-cols-2">
            <TextField
              name="player_name"
              label="Player name"
              autoComplete="nickname"
              defaultValue={values.player_name ?? defaults.player_name ?? ""}
              error={errors.player_name}
              hint="Shown on your public player card."
              maxLength={32}
              required
            />
            <TextField
              name="free_fire_ign"
              label="Free Fire IGN"
              autoComplete="off"
              defaultValue={values.free_fire_ign ?? defaults.free_fire_ign ?? ""}
              error={errors.free_fire_ign}
              hint="Your in-game name. Past registrations keep the name they were entered with."
              maxLength={20}
              required
            />
            <TextField
              name="instagram_username"
              label="Instagram username"
              autoComplete="off"
              defaultValue={values.instagram_username ?? defaults.instagram_username ?? ""}
              error={errors.instagram_username}
              hint="Optional. Without the @."
              maxLength={30}
            />
            <TextField
              name="kick_username"
              label="Kick username"
              autoComplete="off"
              defaultValue={values.kick_username ?? defaults.kick_username ?? ""}
              error={errors.kick_username}
              hint="Optional."
              maxLength={25}
            />
          </div>
          <div>
            <SubmitButton className="md:w-auto md:px-10">Save profile</SubmitButton>
          </div>
        </>
      )}
    </AuthForm>
  );
}

export function SetUidForm() {
  return (
    <AuthForm action={setInitialUidAction} schema={setUidSchema} className="flex flex-col gap-5">
      {({ errors, values }) => (
        <>
          <TextField
            name="free_fire_uid"
            label="Free Fire UID"
            inputMode="numeric"
            autoComplete="off"
            defaultValue={values.free_fire_uid}
            error={errors.free_fire_uid}
            hint="8 to 12 digits. You can set this once. Later changes need admin approval."
            maxLength={12}
            required
          />
          <div>
            <SubmitButton className="md:w-auto md:px-10">Save UID</SubmitButton>
          </div>
        </>
      )}
    </AuthForm>
  );
}

export function RequestUidChangeForm({ currentUid }: { currentUid: string }) {
  return (
    <AuthForm action={requestUidChangeAction} schema={uidChangeSchema} className="flex flex-col gap-5">
      {({ errors, values }) => (
        <>
          <p className="text-[15px] text-mist">
            Your current UID <span className="font-semibold text-paper tabular-nums">{currentUid}</span> stays active until an admin approves a change.
          </p>
          <TextField
            name="requested_uid"
            label="New Free Fire UID"
            inputMode="numeric"
            autoComplete="off"
            defaultValue={values.requested_uid}
            error={errors.requested_uid}
            hint="8 to 12 digits."
            maxLength={12}
            required
          />
          <TextField
            name="reason"
            label="Reason (optional)"
            autoComplete="off"
            defaultValue={values.reason}
            error={errors.reason}
            hint="Helps the review team. Up to 500 characters."
            maxLength={500}
          />
          <div>
            <SubmitButton variant="secondary" className="md:w-auto md:px-10">
              Submit change request
            </SubmitButton>
          </div>
        </>
      )}
    </AuthForm>
  );
}
