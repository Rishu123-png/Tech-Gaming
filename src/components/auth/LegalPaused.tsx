import Link from "next/link";
import { buttonClasses } from "@/components/ui/Button";

/**
 * Shown instead of the sign-up or onboarding form while the Terms and Privacy Policy
 * are not yet published. Nothing is accepted in this state.
 */
export function LegalPaused({ message }: { message: string }) {
  return (
    <div className="flex flex-col gap-6">
      <div role="status" className="rounded-md border border-blue/40 bg-blue/10 px-4 py-4 text-[15px] leading-relaxed text-paper">
        {message}
      </div>
      <p className="text-[15px] leading-relaxed text-mist">
        Account creation opens once the reviewed Terms &amp; Conditions and Privacy Policy are published. You can read the current
        placeholder pages in the meantime.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Link href="/terms" className={buttonClasses("secondary", "lg", "w-full")}>
          View Terms
        </Link>
        <Link href="/privacy" className={buttonClasses("secondary", "lg", "w-full")}>
          View Privacy Policy
        </Link>
      </div>
    </div>
  );
}
