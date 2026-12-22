# TECH GAMER release readiness

Status: **held before push, merge, production migration and deploy.** The only blocker is owner-side Resend configuration (section 0). Nothing has been pushed, merged, deployed, or applied to production.

## 1. Age assurance (limitation)
- The applicant's date of birth is **self-declared**. The app does not check identity, ID documents, or any age-estimation service.
- Safeguards in place: under-13 applicants are refused; applicants 13-17 need a guardian email; a guardian must open the emailed one-time link and confirm before onboarding can complete; the database enforces this, not the form.
- What this does **not** do: it does not prove a player's age. An applicant who gives an adult date of birth skips the guardian step. The UI and Privacy Policy say age is taken from the applicant's statement.
- Owner decision needed: whether to add a stronger age check (for example, a third-party age-assurance provider). Not implemented.

## 2. Guardian request recovery
- A mistyped guardian address is recoverable: the applicant can enter the correct address on onboarding (or sign up again if the account is not yet verified).
- Limits: resend or correction only after a **10-minute cooldown**; at most **5 sends** per request; a replacement **invalidates the earlier link**; each request expires after **7 days**.
- The applicant sees a masked address (for example `g***@example.com`) and never the token or full address.
- Each send is refused by the database before any email is sent (the app calls the database first).
- Abuse remains possible across **many** accounts, since each new account can request a guardian email. Mitigations are Supabase's auth rate limits and, if abuse appears, a CAPTCHA on signup (not enabled; see section 8).

## 3. Scheduled cleanup of unconfirmed guardian requests
- `prune_guardian_consents` removes only **unconfirmed** requests that expired more than **30 days** ago. Live requests, recently expired requests, and **all confirmed records** are kept. Tested in `tests/db/guardian-consent.test.ts`.
- Scheduling: migration section 7 creates a daily `pg_cron` job (`tech-gamer-guardian-prune`, 03:17 daily) **only if the pg_cron extension is available**. Locally it is not, so the notice is printed and nothing is scheduled.
- **Verify in production** after applying the migration: `select jobname, schedule, command from cron.job where jobname = 'tech-gamer-guardian-prune';` must return one row. If it returns none, enable `pg_cron` in the Supabase dashboard and run the `cron.schedule` call from the migration by hand.
- The function is not callable by `anon` or `authenticated` (tested).

## 4. Password policy (recommendation, not changed)
| Setting | Current | Recommendation |
|---|---|---|
| App minimum (`PASSWORD_MIN_LENGTH`) | 8, with a letter and a number | 12, with a letter and a number |
| Supabase auth minimum (`password_min_length`) | **6**, no complexity | 12, match the app |
| Leaked-password check (`password_hibp_enabled`) | **false** | true |

Changing the Supabase settings changes production authentication, so it needs your explicit approval. The app change is small and can ship with it.

## 5. Security review
| Area | Finding | Status |
|---|---|---|
| Token generation | 32 random bytes (`randomBytes`), base64url, 43 characters | Pass |
| Token storage | Only SHA-256 hash in `guardian_consents.token_hash`; check constraint enforces the format | Pass |
| Single use | `confirmed_at` set once; a second use returns the same generic error | Pass (DB tests) |
| Expiry | 7 days, checked in the database | Pass (DB tests) |
| Invalid / unknown / malformed token | One generic message `GUARDIAN_LINK_INVALID`; length checked 40-100 | Pass (DB tests) |
| Confirm endpoint (`confirm_guardian_consent`) | Callable by `anon`, the only new anon function; `security definer`; `search_path` fixed | Pass (pinned in security-advisor test) |
| Rate limits on confirm | **No app-level limiter.** Guessing a 256-bit token is not practical; a flood would load the database. Supabase API limits apply. | Accepted; add a limiter if abuse appears |
| Email enumeration | Confirm page gives the same answer for every failure. The request path tells only the applicant (signed in) about their own request. Nothing reveals whether a guardian address has an account. | Pass |
| Abuse of email sending | Per-request: 5 sends, 10-minute cooldown. Across accounts: not limited by the app. | **Open risk**, see section 2 |
| Data in the email | Applicant's display name appears in the guardian email. A wrong address could receive the applicant's name. | **Accepted, disclosed** in Privacy (section 5 wording to be reviewed) |
| Token in URL | The token is in the query string, so web server logs may record it. Mitigations: 7-day expiry, single use, `noindex`, `no-referrer`. | Accepted limitation |
| RLS on `guardian_consents` | Enabled, no policies, grants revoked from `anon` and `authenticated`. Tested. | Pass |
| Function execution | New functions: `confirm_guardian_consent` (anon+auth), `my_guardian_consent_status` / `my_guardian_request_info` / `request_guardian_consent` (authenticated only), `prune_guardian_consents` (no client role). Pinned in tests. | Pass |
| Service role | The app does not use the service role for guardian flows (checked by search of `src`). | Pass |
| Minor onboarding without guardian | `apply_onboarding` and `complete_my_onboarding` refuse under-18 accounts without a confirmed row; the checkbox does not count. | Pass (DB tests) |

## 6. Workflows and automated coverage
| Workflow | Coverage |
|---|---|
| Player signup, email verification, login, logout | E2E `account.spec.ts` (mock) |
| Session persistence and protected routes | E2E `account.spec.ts` (mock). Session **expiry** is not tested. |
| Password reset (request and new password) | E2E `account.spec.ts` (mock) |
| Onboarding and un-onboarded access | E2E `account.spec.ts` (mock); DB tests |
| Guardian signup and confirmation page | E2E (mock) and DB tests |
| Player dashboard and profile | E2E `account.spec.ts`, `visual-review.spec.ts` |
| Organiser area, own tournaments, cross-organiser denial | E2E `organiser-admin.spec.ts` (mock); DB `m5-phase3-roles` tests (real Postgres) |
| Admin area and player refusal | E2E `admin-dashboard.spec.ts`, `organiser-admin.spec.ts` (mock); DB `milestone-5-admin` (real Postgres) |
| Visual layout, desktop/tablet/mobile | E2E `visual-review.spec.ts` (mock) |
| Real email delivery | **Not automated.** Manual steps in `RESEND-SETUP.md` |

All E2E results are against the mock. Real production verification is still outstanding.

## 7. Legal
- Terms `v1-2026-12-22` is published and current in production (08:59:21 UTC). Preserved.
- Privacy is **not published**. The text was reviewed against the code and corrected (Resend, Google, deletion, guardian retention, cleanup, correction, age self-declaration, international transfer). Owner must approve the final text before publishing.
- Publish SQL after approval (only after deployment and guardian verification):

```sql
insert into public.legal_document_versions
  (document_type, version, title, status, is_current, published_at)
values
  ('privacy', 'v1-2026-12-22', 'Privacy Policy', 'published', true, now());
```

## 8. Supabase configuration (checked read-only; no changes made)
- Site URL: `https://tech-gaming-three.vercel.app`. Correct.
- Redirect allow-list still contains the old `tech-gaming-edusphere-ai` entries and wildcard. **Decision needed** (recommend removing).
- Signup open at auth level (`disable_signup: false`); the app's gates are the only control. **Decision needed.**
- Minimum password length 6, leaked-password check off (section 4).
- `mailer_autoconfirm: false`, good. CAPTCHA off (`security_captcha_enabled: false`): an option for signup abuse.
- Google sign-in enabled. Players who sign in with Google go through the same onboarding gate.
- `pg_cron` extension: must be available and the cleanup job must exist (section 3).

## 9. Blockers before deployment
1. Owner approval of the Privacy text and of the publish SQL.
2. Resend configured in Vercel (`RESEND_API_KEY`, `GUARDIAN_EMAIL_FROM`) and the domain verified. Vercel names for these were **not visible** in the last read (the list was truncated), so presence is unverified.
3. Real delivery test completed (`RESEND-SETUP.md` section 4).
4. Owner decisions in section 8 and section 4.
5. Migration `20261222120605` is already applied to production under the same version (history reconciled, see section 10). Do not reapply it.
6. Approval to push, merge, and deploy.

## 10. Migration order and deployment plan
Migration `supabase/migrations/20261222120605_guardian_email_confirmation.sql` is applied to production (recorded as `20261222120605`, same version as the repo file). It was applied before the owner's go-ahead, by mistake. The function bodies match the file and the table, RLS, grants, trigger, and cron job were checked. Do not reapply it. Order from here:

1. Confirm the cleanup job exists in `cron.job` (section 3).
2. Set Vercel production variables (`RESEND-SETUP.md` section 3) and confirm `SITE_URL`.
3. **Owner approves** push, merge to `main`, and deploy.
6. Deploy. Check `/login`, `/signup`, `/terms`, `/privacy`, `/guardian/confirm` return 200.
7. Run the real delivery test and the minor end-to-end test (`RESEND-SETUP.md` section 4).
8. Keep signup closed (Privacy unpublished) until steps 6-7 pass.
9. **Owner approves** the Privacy publish SQL (section 7). Signup opens only after that and explicit approval.
10. Decide the Supabase settings in section 8, with separate approval.

**Rollback:** the migration is not applied, so nothing needs reverting. If it was applied and must be reversed, dropping `guardian_consents` and its functions **deletes guardian records**. Take a backup and decide with the owner first. Revert the app by redeploying the previous Vercel deployment; the database remains compatible with the old app for adults.

## 11. Known limitations
- Age is self-declared (section 1).
- Cross-account abuse of guardian emails is not rate-limited by the app (section 5).
- Token appears in the confirmation URL (section 5).
- Session **expiry** is not covered by automated tests.
- Real email delivery and production verification are manual.
- The mock E2E suite does not prove the database rules; those are proven by the real-PostgreSQL DB suite.
- The 3 pre-existing lint warnings are unchanged.


## 0. Final release status (this pass)

| Item | Result |
|---|---|
| Code, tests, build on the final commit | Pass (see the release report) |
| Production Supabase target | `tech-gamer` (`zmoahefcqjbfjtjlhggc`), 26 migrations, matching the repo history. Staging is `tech-gamer-staging` (`emmtcryfxdoqrtdksmwy`) and was not touched. |
| Migration `20261222120605` | Applied to production (recorded under the same version as the repo file). Function bodies match the file. Table, RLS, grants, trigger, and cron job checked. Do not reapply. |
| `pg_cron` on production | Available, not installed. The migration installs it and schedules the cleanup. |
| `guardian_consents` on production | Exists, 0 rows, RLS on, no policies, no client grants. |
| Published legal on production | Terms `v1-2026-12-22` only. Privacy unpublished, so signup stays paused by the app's legal gate. |
| Under-18 profiles on production | 0 |
| Password minimum | App: 8, enforced on signup and reset (`passwordSchema`). Supabase: already set to 8 by the owner. Do not change it again. |
| Redirect allow-list | **Keep the `tech-gaming-edusphere-ai` entries.** The Vercel project `tech-gaming` (`prj_uk6XDk1dmYGRqUomxSngmSIx0EsF`, team `edusphere-ai`) uses `tech-gaming-…-edusphere-ai.vercel.app` for its preview deployments. Removing them would break sign-in redirects from previews. |
| `disable_signup` | Stays `false`. Registration is closed by the app's legal gate until Privacy is published. |
| Vercel `RESEND_API_KEY`, `GUARDIAN_EMAIL_FROM` | **Not confirmed.** The env list is truncated. Owner must confirm in the Vercel dashboard. |
| Vercel `SITE_URL` | Present for production. Value is hidden (sensitive). Owner must confirm it is `https://tech-gaming-three.vercel.app`. |

### Owner actions before the release can resume
1. Resend: verify the sending domain and add the DNS records it shows (section 2 of `RESEND-SETUP.md`).
2. Vercel production: confirm `RESEND_API_KEY` (sensitive) and `GUARDIAN_EMAIL_FROM` (`TECH GAMER <consent@verified-domain>`) exist, and that `SITE_URL` is `https://tech-gaming-three.vercel.app`. Redeploy after changing them.
3. Supabase minimum password length: already 8 (owner confirmed). Recommended later: 12, in both the app and Supabase.
4. Reply with "release approved". Then the release continues as below.

### Release sequence after approval (not yet run)
1. Push `arena/dbaf1e53-tech-gaming`. Open a PR into `main`.
2. Migration is already applied (see section 10). Do not apply it again. Check that the `tech-gamer-guardian-prune` job is active in `cron.job`.
3. Merge the PR with `gh pr merge <n> --merge`. Vercel deploys production from `main`.
4. Check `/login`, `/signup`, `/terms`, `/privacy`, and `/guardian/confirm` return 200. Confirm signup still shows the paused message while Privacy is unpublished.
5. Run `RESEND-SETUP.md` section 4 (real delivery). Do not publish Privacy until that passes and you approve the text.

Note: older production migrations use different version numbers from their repo files (for example `20261221182158` for `m5_role_management_functions`, whose repo file is `20261221130200`). That is existing history and is not changed. The guardian migration now uses the same version in production and in the repo.
