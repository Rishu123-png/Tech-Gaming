/**
 * Minimal, safe renderer for the legal documents. Supports only what the documents use:
 * "## " and "### " headings, "- " bullet lists, paragraphs, **bold** and [text](url) links.
 * It produces plain data, never HTML, and links are limited to https: and mailto: addresses.
 */

export type LegalInline =
  | { kind: "text"; text: string }
  | { kind: "strong"; text: string }
  | { kind: "link"; text: string; href: string };

export type LegalBlock =
  | { kind: "h2"; text: string }
  | { kind: "h3"; text: string }
  | { kind: "ul"; items: string[] }
  | { kind: "p"; text: string };

const SAFE_HREF = /^(https:\/\/|mailto:)[^\s]+$/;

/** Splits markdown into blocks. Blank lines separate blocks. */
export function parseLegalBlocks(source: string): LegalBlock[] {
  const blocks: LegalBlock[] = [];
  for (const raw of source.split(/\n\s*\n/)) {
    const lines = raw
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length === 0) continue;

    if (lines.length === 1 && lines[0].startsWith("## ")) {
      blocks.push({ kind: "h2", text: lines[0].slice(3).trim() });
    } else if (lines.length === 1 && lines[0].startsWith("### ")) {
      blocks.push({ kind: "h3", text: lines[0].slice(4).trim() });
    } else if (lines.every((l) => l.startsWith("- "))) {
      blocks.push({ kind: "ul", items: lines.map((l) => l.slice(2).trim()) });
    } else {
      blocks.push({ kind: "p", text: lines.join(" ") });
    }
  }
  return blocks;
}

/** Splits inline text into plain, bold and link segments. Unsafe link targets render as plain text. */
export function parseLegalInline(text: string): LegalInline[] {
  const out: LegalInline[] = [];
  const pattern = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^\s()]*(?:\([^\s()]*\)[^\s()]*)*)\)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) out.push({ kind: "text", text: text.slice(last, index) });
    if (match[1] !== undefined) {
      out.push({ kind: "strong", text: match[1] });
    } else if (SAFE_HREF.test(match[3])) {
      out.push({ kind: "link", text: match[2], href: match[3] });
    } else {
      out.push({ kind: "text", text: match[2] });
    }
    last = index + match[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}
