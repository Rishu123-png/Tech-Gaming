"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import type { z } from "zod";
import { fieldErrorsFrom, formValues } from "@/lib/account/validation";
import { IDLE, type FormState } from "@/lib/auth/form-state";
import { FormAlert } from "./fields";
import { buttonClasses } from "@/components/ui/Button";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

/**
 * Form wrapper: validates with the shared schema in the browser first (fast, clear feedback),
 * then submits to the server action, which validates again. The server result always wins.
 */
export function AuthForm({
  action,
  schema,
  children,
  className,
}: {
  action: Action;
  schema: z.ZodType;
  children: (ctx: { errors: Record<string, string>; values: Record<string, string> }) => React.ReactNode;
  className?: string;
}) {
  const [state, dispatch, isPending] = useActionState(action, IDLE);
  const [clientErrors, setClientErrors] = useState<Record<string, string> | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // Move focus to the first invalid field once the error state is rendered (keyboard and screen-reader users).
  useEffect(() => {
    if (!clientErrors || Object.keys(clientErrors).length === 0) return;
    formRef.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
  }, [clientErrors]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const data = formValues(new FormData(event.currentTarget));
    const result = schema.safeParse(data);
    if (!result.success) {
      event.preventDefault();
      setClientErrors(fieldErrorsFrom(result.error));
      return;
    }
    setClientErrors(null);
  }

  const errors = clientErrors ?? state.fieldErrors ?? {};
  const values = state.values ?? {};

  return (
    <form ref={formRef} action={dispatch} onSubmit={handleSubmit} noValidate className={className} aria-busy={isPending || undefined}>
      {state.status === "error" && state.message && !clientErrors ? <FormAlert status="error" message={state.message} /> : null}
      {state.status === "success" && state.message ? <FormAlert status="success" message={state.message} /> : null}
      {state.status === "success" && state.next ? (
        <Link href={state.next} className={buttonClasses("primary", "lg", "mb-6 w-full")}>
          Continue to your dashboard
        </Link>
      ) : null}
      {clientErrors && Object.keys(clientErrors).length > 0 ? (
        <p className="sr-only" role="alert">
          Check the highlighted fields.
        </p>
      ) : null}
      {children({ errors, values })}
    </form>
  );
}
