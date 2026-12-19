const dateFormatter = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : dateFormatter.format(d);
}

export const DOCUMENT_LABELS: Record<"terms" | "privacy", string> = {
  terms: "Terms & Conditions",
  privacy: "Privacy Policy",
};

export const UID_STATUS_LABELS: Record<"pending" | "approved" | "rejected", string> = {
  pending: "Pending review",
  approved: "Approved",
  rejected: "Rejected",
};
