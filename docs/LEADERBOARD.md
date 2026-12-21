# Public leaderboard: standings formula

The leaderboard is read from the database. Each tournament has its own standings for Solo and Squad.
The source is the `get_public_standings(p_tournament_id, p_format)` function
(`supabase/migrations/20261221101223_public_standings.sql`). The app reads it through
`src/lib/leaderboard/queries.ts`.

## What counts

A result counts only when all of these are true:

- The match has `matches.status = 'completed'`. Scheduled, live and cancelled matches never count.
- The tournament is not `draft`.
- The entry (`registrations`) is `submitted` or `confirmed`. Withdrawn entries never count.
- The entry's format matches the requested format (`solo` or `squad`).
- The result exists in `match_results` for that match. Only rows entered by the organiser are used.

An entry appears in the standings only if it has at least one counted result.

The database has no separate verification column. A completed match is treated as verified. If a
verification step is added later, it must be added to this filter and to the test suite.

## Points, wins and kills

For each entry, across all its counted matches:

| Column   | Meaning                                              |
|----------|------------------------------------------------------|
| matches  | Number of counted matches where the entry has a result |
| wins     | Number of counted matches where `placement = 1`      |
| kills    | Sum of `kills`                                       |
| points   | Sum of `points`, as entered by the organiser         |

The name shown is the in-game name snapshot (Solo) or the squad name snapshot (Squad), taken when the entry was made.

Points are never calculated by the site. The site adds up the points the organiser entered.

## Ranking

Entries are sorted by:

1. `points`, highest first
2. `wins`, highest first
3. `kills`, highest first

Entries that are still tied after all three keys share the same rank. The next rank then skips
(competition ranking, "1224"). Example: two entries tied on all three keys are both rank 2, and the next
entry is rank 4.

Only these three keys are used. Names, registration times and entry order do not change the rank.

## Which tournament is shown

The leaderboard page shows the tournament chosen with `?tournament=`. Without a choice it shows the most recent
tournament (latest start date). The home preview shows the Solo standings of that same most recent tournament.
Standings are read at request time. The home page revalidates every 60 seconds, so it is never frozen at build time.

## Empty and error states

- No counted matches: the page shows "No standings yet". No sample rows are shown.
- The standings call fails: the page shows an explicit alert ("Standings could not be loaded").
  It never falls back to sample data.
- Supabase is not configured: the page says that standings are not connected yet.

## Privacy

The function is the only function that anonymous visitors can run to read registration data. It returns only rank, name, matches,
wins, kills and points. It does not return account IDs, UIDs, emails, or Player IDs. Registration rows
stay private. The public read goes through this function and not through a table policy.

## Tests

- `tests/db/round-21-standings.test.ts` runs on real PostgreSQL. It covers the filters, the ranking
  and ties, the empty state, and the anonymous privilege.
- `tests/e2e/leaderboard.spec.ts` is MOCK E2E. It covers the page states only and does not prove the
  database rules.
