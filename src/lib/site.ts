export const siteConfig = {
  name: "TECH GAMER",
  /** Canonical production origin. Metadata only; auth links come from SITE_URL via src/lib/auth/origin.ts. */
  url: "https://tech-gaming-three.vercel.app",
  description:
    "TECH GAMER is a Free Fire tournament and esports platform. Compete in Solo and Squad tournaments, track your performance and climb the leaderboard.",
  tagline: "Your arena. Your competition. Your journey.",
  /** Official community channels. */
  social: {
    instagram: {
      handle: "@_tech_gamer_01",
      url: "https://www.instagram.com/_tech_gamer_01/",
      /** Owner-supplied QR code, served from /public/images/social. */
      qrSrc: "/images/social/instagram-qr.png",
      qrWidth: 720,
      qrHeight: 827,
    },
    kick: {
      label: "Kick",
      handle: "tech-gaming01",
      url: "https://kick.com/tech-gaming01",
    },
  },
} as const;
