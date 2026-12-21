import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { Container } from "@/components/ui/Container";
import { InstagramButton, KickButton } from "@/components/social/SocialButtons";
import { footerNav } from "@/lib/navigation";
import { siteConfig } from "@/lib/site";

export function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="mt-auto border-t border-line bg-ink-raised">
      <Container className="py-14 sm:py-16">
        <div className="grid grid-cols-1 gap-12 sm:grid-cols-2 lg:grid-cols-[1.4fr_repeat(3,1fr)]">
          <div className="max-w-sm">
            <Logo markId="tg-mark-footer" />
            <p className="mt-5 text-base leading-relaxed text-mist">
              TECH GAMER is a Free Fire tournament and esports platform for Solo and Squad competition. Free entry,
              fair play and a leaderboard that rewards consistency.
            </p>
            <p className="mt-4 font-display text-lg font-bold uppercase tracking-wide text-paper/90">
              {siteConfig.tagline}
            </p>
          </div>

          {footerNav.map((group) => (
            <nav key={group.title} aria-label={group.title}>
              <h2 className="font-display text-sm font-bold uppercase tracking-[0.2em] text-blue">{group.title}</h2>
              <ul className="mt-4 flex flex-col">
                {group.items.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="inline-flex min-h-11 items-center text-base text-mist transition-colors hover:text-paper"
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-12 flex flex-col gap-4 border-t border-line pt-8 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap gap-3">
            <KickButton label="Kick" className="min-h-11 px-4 text-sm" />
            <InstagramButton className="min-h-11 px-4 text-sm" />
          </div>
          <p className="text-sm text-muted">
            © {year} TECH GAMER. Not affiliated with or endorsed by Garena or Free Fire.
          </p>
        </div>
      </Container>
    </footer>
  );
}
