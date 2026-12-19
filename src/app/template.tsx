/**
 * Re-mounts on every navigation, giving each page a short cinematic entrance.
 * The header and footer live in the root layout, so they persist and never flicker.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="animate-page-in">{children}</div>;
}
