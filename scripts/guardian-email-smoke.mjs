#!/usr/bin/env node
/**
 * REAL DELIVERY TEST (run by the owner, not by CI). Sends ONE test email through Resend, using the same
 * sender configuration the app uses. It contains no real guardian link and no token.
 *
 *   RESEND_API_KEY=... GUARDIAN_EMAIL_FROM="TECH GAMER <consent@yourdomain>" \
 *     node scripts/guardian-email-smoke.mjs you@yourdomain
 *
 * Put the key in your shell for this one command only. Do not commit it, paste it into chat, or store it in a file.
 * The script prints the HTTP status and the Resend message id. It never prints the key.
 */
const apiKey = (process.env.RESEND_API_KEY ?? "").trim();
const from = (process.env.GUARDIAN_EMAIL_FROM ?? "").trim();
const to = (process.argv[2] ?? "").trim();

if (!apiKey || !from) {
  console.error("Missing RESEND_API_KEY or GUARDIAN_EMAIL_FROM in the environment.");
  process.exit(2);
}
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
  console.error("Usage: node scripts/guardian-email-smoke.mjs <recipient@example.com>");
  process.exit(2);
}

const body = [
  "This is a TECH GAMER delivery test.",
  "",
  "It contains no guardian link. If you received it, the sender domain and the API key work.",
  "You can ignore this message.",
].join("\n");

const res = await fetch("https://api.resend.com/emails", {
  method: "POST",
  headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
  body: JSON.stringify({ from, to: [to], subject: "TECH GAMER delivery test", text: body }),
  signal: AbortSignal.timeout(15000),
});
const json = await res.json().catch(() => ({}));
console.log(`HTTP ${res.status}`);
if (res.ok) {
  console.log(`Accepted by Resend, message id: ${json.id ?? "(none)"}`);
  console.log("Now check the inbox and spam folder for the test email.");
  process.exit(0);
}
console.error(`Resend refused the message: ${json.name ?? "error"} ${json.message ?? ""}`.trim());
process.exit(1);
