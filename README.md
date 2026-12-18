# TECH GAMER

Free Fire tournament and esports platform: frontend (Milestone 1 — Premium Website Foundation & Homepage).

## Stack

- Next.js 16 (App Router) · React 19 · TypeScript (strict)
- Tailwind CSS v4 (design tokens in `src/app/globals.css`)
- Lucide icons
- Self-hosted fonts via `@fontsource` (Inter Variable, Barlow Condensed) — no runtime font requests
- Planned backend: Supabase (PostgreSQL + Supabase Auth). **Not connected in this milestone.**

## Structure

```
src/
  app/                  Routes (App Router). One folder per public route.
  components/
    brand/              Logo / wordmark
    layout/             Site header (responsive nav), footer
    ui/                 Design-system primitives: Button, Badge, Container, SectionHeader, PendingLink, PlaceholderPage
    home/               Homepage sections
    tournaments/        TournamentCard (default + compact)
    leaderboard/        LeaderboardTable (table on md+, stacked list on mobile)
  data/demo.ts          DEMO-ONLY content. Replace with database queries in later milestones.
  lib/                  Site config, navigation, class helper
public/images/          Original hero artwork (no third-party Free Fire artwork)
```

## Routes

| Route | Status |
| --- | --- |
| `/` | Homepage (complete) |
| `/tournaments` | Placeholder with demo listings |
| `/leaderboard` | Placeholder with demo standings |
| `/rules`, `/about`, `/terms`, `/privacy`, `/contact` | Placeholders — no invented content |
| `/login`, `/signup` | Placeholders — no authentication yet |

## Scripts

```bash
npm install
npm run dev         # http://localhost:3000
npm run lint
npm run typecheck
npm run build
npm run start
```

## Notes

- All tournament, leaderboard and player data is clearly labelled demonstration data.
- Kick and Instagram links are placeholders until official URLs are confirmed (`src/lib/site.ts`).
- Entry is free at launch; there is no payment or premium membership.
