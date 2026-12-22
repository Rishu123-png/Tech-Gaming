"use client";

import Link from "next/link";
import { useActionState } from "react";
import { confirmGuardianAction } from "@/app/actions/guardian";
import { IDLE } from "@/lib/auth/form-state";
import { FormAlert, SubmitButton } from "./fields";

/** Guardian confirmation. The token travels only as a hidden field and is never shown on the page. */
export function GuardianConfirmForm({ token }: { token: string }) {
  const [state, dispatch] = useActionState(confirmGuardianAction, IDLE);

  if (state.status === "success") {
    return <FormAlert status="success" message={state.message ?? "Thank you. Consent confirmed."} />;
  }

  return (
    <form action={dispatch} className="flex flex-col gap-6">
      <input type="hidden" name="token" value={token} />
      {state.status === "error" && state.message ? <FormAlert status="error" message={state.message} /> : null}
      <p className="text-[15px] leading-relaxed text-mist">
        By confirming, you agree on the player&apos;s behalf to our{" "}
        <Link href="/terms" className="font-semibold text-blue underline underline-offset-4">
          Terms &amp; Conditions
        </Link>{" "}
        and{" "}
        <Link href="/privacy" className="font-semibold text-blue underline underline-offset-4">
          Privacy Policy
        </Link>
        . This link can be used once.
      </p>
      <SubmitButton>I confirm I agree on the player&apos;s behalf</SubmitButton>
    </form>
  );
}
