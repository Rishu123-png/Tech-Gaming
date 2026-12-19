/** Shared result shape for form server actions (used with React's useActionState). */
export type FormState = {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
  /** Echoed non-sensitive values so the form keeps what the player typed. Never includes passwords. */
  values?: Record<string, string>;
  /** Set when the account needs a specific next step (for example: verify email). */
  next?: string;
};

export const IDLE: FormState = { status: "idle" };
