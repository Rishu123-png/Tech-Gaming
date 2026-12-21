"use client";

import { useId, useState, type InputHTMLAttributes } from "react";
import { useFormStatus } from "react-dom";
import { Eye, EyeOff, Loader2, AlertCircle, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { buttonClasses } from "@/components/ui/Button";

const inputBase =
  "min-h-12 w-full rounded-md border bg-ink px-4 py-3 text-base text-paper placeholder:text-muted transition-[border-color,box-shadow] duration-200 focus:outline-none focus:ring-2 focus:ring-blue/60 disabled:opacity-60";

type FieldProps = {
  name: string;
  label: string;
  error?: string;
  hint?: React.ReactNode;
  defaultValue?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "name" | "defaultValue">;

export function TextField({ name, label, error, hint, defaultValue, className, ...rest }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="font-display text-sm font-bold uppercase tracking-wider text-mist">
        {label}
      </label>
      <input
        id={id}
        name={name}
        defaultValue={defaultValue}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined}
        className={cn(inputBase, error ? "border-live/70" : "border-line-strong focus:border-blue", className)}
        {...rest}
      />
      {hint ? (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
      {error ? <FieldError id={errorId} message={error} /> : null}
    </div>
  );
}

export function PasswordField({ name, label, error, hint, autoComplete = "current-password", ...rest }: Omit<FieldProps, "type">) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="font-display text-sm font-bold uppercase tracking-wider text-mist">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          aria-invalid={error ? true : undefined}
          aria-describedby={[hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined}
          className={cn(inputBase, "pr-14", error ? "border-live/70" : "border-line-strong focus:border-blue")}
          {...rest}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 inline-flex w-14 items-center justify-center text-mist transition-colors hover:text-paper focus-visible:outline-2 focus-visible:outline-blue"
        >
          {visible ? <EyeOff aria-hidden className="size-5" /> : <Eye aria-hidden className="size-5" />}
        </button>
      </div>
      {hint ? (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
      {error ? <FieldError id={errorId} message={error} /> : null}
    </div>
  );
}

export function CheckField({
  name,
  defaultChecked,
  error,
  children,
  onChange,
}: {
  name: string;
  defaultChecked?: boolean;
  error?: string;
  children: React.ReactNode;
  onChange?: (checked: boolean) => void;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="flex min-h-12 cursor-pointer items-start gap-3 text-[15px] leading-relaxed text-mist">
        <input
          id={id}
          name={name}
          type="checkbox"
          defaultChecked={defaultChecked}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => onChange?.(e.currentTarget.checked)}
          className="mt-0.5 size-6 shrink-0 cursor-pointer accent-purple focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
        />
        <span>{children}</span>
      </label>
      {error ? <FieldError id={errorId} message={error} /> : null}
    </div>
  );
}

export function FieldError({ id, message }: { id?: string; message: string }) {
  return (
    <p id={id} className="flex items-start gap-2 text-sm text-live">
      <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{message}</span>
    </p>
  );
}

export function FormAlert({ status, message }: { status: "error" | "success"; message: string }) {
  const isError = status === "error";
  const Icon = isError ? AlertCircle : CheckCircle2;
  return (
    <div
      role={isError ? "alert" : "status"}
      className={cn(
        "flex items-start gap-3 rounded-md border px-4 py-3 text-[15px] leading-relaxed animate-fade-up",
        isError ? "border-live/40 bg-live/10 text-paper" : "border-blue/40 bg-blue/10 text-paper",
      )}
    >
      <Icon aria-hidden className={cn("mt-0.5 size-5 shrink-0", isError ? "text-live" : "text-blue")} />
      <span>{message}</span>
    </div>
  );
}

export function SubmitButton({ children, variant = "primary", className }: { children: React.ReactNode; variant?: "primary" | "secondary"; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending || undefined}
      className={buttonClasses(variant, "lg", cn("w-full disabled:cursor-wait disabled:opacity-70", className))}
    >
      {pending ? <Loader2 aria-hidden className="size-5 animate-spin" /> : null}
      <span>{pending ? "Please wait…" : children}</span>
    </button>
  );
}
