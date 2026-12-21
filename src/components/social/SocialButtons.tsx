import Image from "next/image";
import { ExternalLink } from "@/components/ui/ExternalLink";
import { InstagramGlyph, KickGlyph } from "@/components/social/SocialIcons";
import { siteConfig } from "@/lib/site";
import { cn } from "@/lib/cn";

const { instagram, kick } = siteConfig.social;

const buttonBase =
  "inline-flex min-h-12 max-w-full min-w-0 items-center justify-center gap-2.5 rounded-md border border-line-strong bg-panel px-5 font-display text-base font-bold uppercase tracking-wide text-paper [overflow-wrap:anywhere] transition-[border-color,color,background-color,transform] duration-200 hover:border-blue hover:text-blue active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-blue";

/** Instagram profile button. */
export function InstagramButton({ className }: { className?: string }) {
  return (
    <ExternalLink href={instagram.url} className={cn(buttonBase, className)}>
      <InstagramGlyph />
      Follow {instagram.handle}
    </ExternalLink>
  );
}

/** Kick channel button. */
export function KickButton({ className, label = "Watch on Kick" }: { className?: string; label?: string }) {
  return (
    <ExternalLink href={kick.url} className={cn(buttonBase, className)}>
      <KickGlyph />
      {label}
    </ExternalLink>
  );
}

/** Owner-supplied Instagram QR code, sized responsively and labelled for screen readers. */
export function InstagramQr({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-col items-center gap-3", className)}>
      <div className="rounded-md bg-white p-3 shadow-card">
        <Image
          src={instagram.qrSrc}
          alt={`Instagram QR code for ${instagram.handle}. Scan to open the profile.`}
          width={instagram.qrWidth}
          height={instagram.qrHeight}
          sizes="(min-width: 640px) 192px, 176px"
          className="h-auto w-44 rounded-sm sm:w-48"
        />
      </div>
      <p className="text-center text-xs uppercase tracking-wider text-muted">Scan to follow on Instagram</p>
    </div>
  );
}
