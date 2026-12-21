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
| `/tournaments` | Filterable hub (status + Solo/Squad), demo data |
| `/tournaments/[id]` | Tournament detail pages (statically generated; unknown IDs 404) |
| `/leaderboard` | Solo / Squad tabs, animated points, mobile cards (`?mode=squad`) |
| `/rules` | Structured Solo & Squad rules, FAQ accordion, draft notice |
| `/about` | Platform purpose, pillars and planned modules |
| `/terms`, `/privacy`, `/contact` | Placeholders — no invented legal text or contact details |
| `/login`, `/signup` | Placeholders — no authentication yet |

## Motion & interaction (Milestone 2)

- Route transitions: `src/app/template.tsx` (re-mounts per navigation).
- Scroll reveal: `components/motion/Reveal.tsx` (IntersectionObserver; never hides above-the-fold content).
- Animated numbers: `components/motion/AnimatedNumber.tsx` (leaderboard points).
- Accessible tabs / accordion: `components/ui/Tabs.tsx`, `components/ui/Accordion.tsx`.
- Skeletons and empty states: `components/ui/Skeleton.tsx`, `components/ui/EmptyState.tsx`, `loading.tsx` routes.
- Premium card hover (`card-interactive` utility), ambient drift lighting, mobile menu open/close transition.
- `prefers-reduced-motion` disables all animation and reveal motion.

## Scripts

Requires Node.js 22.3.0 or newer (the unit tests use `node:test` module mocks). `.nvmrc` pins the tested version (22.22.3).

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
- Official community links are configured in `src/lib/site.ts` (Kick: `kick.com/tech-gaming01`; Instagram: `@_tech_gamer_01`). External links open in a new tab with `rel="noopener noreferrer"`.
- The Instagram QR code is the owner-supplied asset at `public/images/social/instagram-qr.png` (resized to 720px wide for the web; the original is not committed).
- Entry is free at launch; there is no payment or premium membership.
