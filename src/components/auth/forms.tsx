"use client";

import Link from "next/link";
import { useActionState } from "react";
import { z } from "zod";
import { AuthForm } from "./AuthForm";
import { CheckField, PasswordField, SubmitButton, TextField, FormAlert } from "./fields";
import {
  emailSchema,
  forgotPasswordSchema,
  loginSchema,
  onboardingSchema,
  resetPasswordSchema,
  signUpSchema,
} from "@/lib/account/validation";
import { PASSWORD_MIN_LENGTH, GUARDIAN_CONSENT_AGE } from "@/lib/account/policy";
import {
  completeOnboardingAction,
  forgotPasswordAction,
  logInAction,
  resendVerificationAction,
  resetPasswordAction,
  signInWithGoogleAction,
  signUpAction,
} from "@/app/actions/auth";
import { IDLE } from "@/lib/auth/form-state";

const legalLinkClass = "inline-flex min-h-11 items-center py-3 font-semibold text-blue underline underline-offset-4 hover:text-paper";

export function GoogleSignInButton({ next = "/dashboard", label = "Continue with Google" }: { next?: string; label?: string }) {
  const [state, dispatch] = useActionState(signInWithGoogleAction, IDLE);
  return (
    <form action={dispatch} className="flex flex-col gap-3">
      <input type="hidden" name="next" value={next} />
      {state.status === "error" && state.message ? <FormAlert status="error" message={state.message} /> : null}
      <GoogleButton label={label} />
    </form>
  );
}

function GoogleButton({ label }: { label: string }) {
  return (
    <SubmitButton variant="secondary">
      <GoogleMark />
      <span>{label}</span>
    </SubmitButton>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-5 shrink-0">
      <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.4 14.6 2.5 12 2.5 6.8 2.5 2.6 6.7 2.6 12S6.8 21.5 12 21.5c6.9 0 9.2-4.8 9.2-7.3 0-.5 0-.8-.1-1.2H12z" />
    </svg>
  );
}

export function OrDivider() {
  return (
    <div className="my-6 flex items-center gap-4" role="separator" aria-label="or">
      <span className="h-px flex-1 bg-line-strong" />
      <span className="font-display text-sm font-bold uppercase tracking-wider text-muted">or</span>
      <span className="h-px flex-1 bg-line-strong" />
    </div>
  );
}

export function LoginForm({ next, notice }: { next: string; notice?: string }) {
  return (
    <>
    <AuthForm action={logInAction} schema={loginSchema}>
      {({ errors, values }) => (
        <div className="flex flex-col gap-5">
          {notice ? <FormAlert status="error" message={notice} /> : null}
          <input type="hidden" name="next" value={next} />
          <TextField
            name="email"
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            defaultValue={values.email}
            error={errors.email}
            required
          />
          <div className="flex flex-col gap-2">
            <PasswordField name="password" label="Password" error={errors.password} autoComplete="current-password" required />
            <Link href="/forgot-password" className="inline-flex min-h-11 items-center self-end text-sm font-semibold text-blue hover:text-paper">
              Forgot password?
            </Link>
          </div>
          <SubmitButton>Log in</SubmitButton>
        </div>
      )}
    </AuthForm>
      <OrDivider />
      <GoogleSignInButton next={next} />
      <p className="pt-6 text-center text-[15px] text-mist">
        New player?{" "}
        <Link href="/signup" className="inline-flex min-h-11 items-center font-semibold text-blue hover:text-paper">
          Create an account
        </Link>
      </p>
    </>
  );
}

export function SignUpForm() {
  return (
    <>
    <AuthForm action={signUpAction} schema={signUpSchema}>
      {({ errors, values }) => (
        <div className="flex flex-col gap-5">
          <TextField
            name="player_name"
            label="Player name"
            autoComplete="nickname"
            defaultValue={values.player_name}
            error={errors.player_name}
            hint="Shown on your public player card. You can change it later."
            maxLength={32}
            required
          />
          <TextField
            name="email"
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            defaultValue={values.email}
            error={errors.email}
            required
          />
          <PasswordField
            name="password"
            label="Password"
            autoComplete="new-password"
            error={errors.password}
            hint={`At least ${PASSWORD_MIN_LENGTH} characters, with a letter and a number.`}
            required
          />
          <PasswordField
            name="confirm_password"
            label="Confirm password"
            autoComplete="new-password"
            error={errors.confirm_password}
            required
          />
          <TextField
            name="date_of_birth"
            label="Date of birth"
            type="date"
            autoComplete="bday"
            defaultValue={values.date_of_birth}
            error={errors.date_of_birth}
            hint="Used only to check eligibility. Never shown publicly."
            required
          />
          <TextField
            name="guardian_email"
            label={`Parent or guardian email (required if you are under ${GUARDIAN_CONSENT_AGE})`}
            type="email"
            autoComplete="off"
            defaultValue={values.guardian_email}
            error={errors.guardian_email}
            hint="If you are under 18, we email this person a link to confirm. Your account cannot be completed until they do."
          />

          <div className="flex flex-col gap-4 rounded-md border border-line bg-ink/60 p-4">
            <CheckField name="accept_terms" error={errors.accept_terms} defaultChecked={values.accept_terms === "on"}>
              I accept the{" "}
              <Link href="/terms" className={legalLinkClass}>
                Terms &amp; Conditions
              </Link>
            </CheckField>
            <CheckField name="acknowledge_privacy" error={errors.acknowledge_privacy} defaultChecked={values.acknowledge_privacy === "on"}>
              I have read the{" "}
              <Link href="/privacy" className={legalLinkClass}>
                Privacy Policy
              </Link>
            </CheckField>
            <CheckField name="guardian_consent" error={errors.guardian_consent} defaultChecked={values.guardian_consent === "on"}>
              If I am under {GUARDIAN_CONSENT_AGE}, a parent or legal guardian has read these terms and agrees to them on my behalf.
            </CheckField>
          </div>

          <SubmitButton>Create account</SubmitButton>
          <p className="text-center text-sm text-muted">
            After you submit, we will email a verification link. Your account is active once you verify your address.
          </p>
        </div>
      )}
    </AuthForm>
      <OrDivider />
      <GoogleSignInButton next="/onboarding" label="Sign up with Google" />
      <p className="mt-3 text-sm text-muted">
        Signing up with Google means you confirm your player details and accept the terms on the next step.
      </p>
      <p className="pt-6 text-center text-[15px] text-mist">
        Already have an account?{" "}
        <Link href="/login" className="inline-flex min-h-11 items-center font-semibold text-blue hover:text-paper">
          Log in
        </Link>
      </p>
    </>
  );
}

export function ResendVerificationForm({ email }: { email: string }) {
  return (
    <AuthForm action={resendVerificationAction} schema={z.object({ email: emailSchema })}>
      {({ errors, values }) => (
        <div className="flex flex-col gap-5">
          <TextField
            name="email"
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            defaultValue={values.email ?? email}
            error={errors.email}
            required
          />
          <SubmitButton variant="secondary">Resend verification email</SubmitButton>
        </div>
      )}
    </AuthForm>
  );
}

export function ForgotPasswordForm() {
  return (
    <AuthForm action={forgotPasswordAction} schema={forgotPasswordSchema}>
      {({ errors, values }) => (
        <div className="flex flex-col gap-5">
          <TextField
            name="email"
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            defaultValue={values.email}
            error={errors.email}
            required
          />
          <SubmitButton>Send reset link</SubmitButton>
          <p className="text-center text-[15px] text-mist">
            Remembered it?{" "}
            <Link href="/login" className="inline-flex min-h-11 items-center font-semibold text-blue hover:text-paper">
              Back to log in
            </Link>
          </p>
        </div>
      )}
    </AuthForm>
  );
}

export function ResetPasswordForm() {
  return (
    <AuthForm action={resetPasswordAction} schema={resetPasswordSchema}>
      {({ errors }) => (
        <div className="flex flex-col gap-5">
          <PasswordField
            name="password"
            label="New password"
            autoComplete="new-password"
            error={errors.password}
            hint={`At least ${PASSWORD_MIN_LENGTH} characters, with a letter and a number.`}
            required
          />
          <PasswordField name="confirm_password" label="Confirm new password" autoComplete="new-password" error={errors.confirm_password} required />
          <SubmitButton>Save new password</SubmitButton>
        </div>
      )}
    </AuthForm>
  );
}

export function OnboardingForm({ suggestedName }: { suggestedName: string }) {
  return (
    <AuthForm action={completeOnboardingAction} schema={onboardingSchema}>
      {({ errors, values }) => (
        <div className="flex flex-col gap-5">
          <TextField
            name="player_name"
            label="Player name"
            autoComplete="nickname"
            defaultValue={values.player_name ?? suggestedName}
            error={errors.player_name}
            hint="Shown on your public player card. You can change it later."
            maxLength={32}
            required
          />
          <TextField
            name="date_of_birth"
            label="Date of birth"
            type="date"
            autoComplete="bday"
            defaultValue={values.date_of_birth}
            error={errors.date_of_birth}
            hint="Used only to check eligibility. Never shown publicly."
            required
          />
          <TextField
            name="guardian_email"
            label={`Parent or guardian email (required if you are under ${GUARDIAN_CONSENT_AGE} and have not already sent a request)`}
            type="email"
            autoComplete="off"
            defaultValue={values.guardian_email}
            error={errors.guardian_email}
            hint="If you are under 18, we email this person a link to confirm. You cannot finish until they do."
          />
          <div className="flex flex-col gap-4 rounded-md border border-line bg-ink/60 p-4">
            <CheckField name="accept_terms" error={errors.accept_terms} defaultChecked={values.accept_terms === "on"}>
              I accept the{" "}
              <Link href="/terms" className={legalLinkClass}>
                Terms &amp; Conditions
              </Link>
            </CheckField>
            <CheckField name="acknowledge_privacy" error={errors.acknowledge_privacy} defaultChecked={values.acknowledge_privacy === "on"}>
              I have read the{" "}
              <Link href="/privacy" className={legalLinkClass}>
                Privacy Policy
              </Link>
            </CheckField>
            <CheckField name="guardian_consent" error={errors.guardian_consent} defaultChecked={values.guardian_consent === "on"}>
              If I am under {GUARDIAN_CONSENT_AGE}, a parent or legal guardian has read these terms and agrees to them on my behalf.
            </CheckField>
          </div>
          <SubmitButton>Complete setup</SubmitButton>
        </div>
      )}
    </AuthForm>
  );
}

