import Link from "next/link";

const NAV_ITEMS = [
  { href: "/", label: "Live Training" },
  { href: "/plan", label: "Workout Plan" },
  { href: "/coach", label: "AI Coach" },
  { href: "/guided", label: "Guided Workout" },
  { href: "/progress", label: "Progress" },
  { href: "/profile", label: "Profile" },
] as const;

/** Shared top navigation bar for Live Training and AI Coach pages. */
export function Navbar({ current }: { current: string }) {
  return (
    <header className="topbar">
      <Link className="brand" href="/" aria-label="FormGuard home">
        <span className="brand-mark" aria-hidden="true"><span /></span>
        <span>form<span className="brand-light">guard</span></span>
      </Link>
      <nav className="training-nav" aria-label="FormGuard sections">
        {NAV_ITEMS.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={current === item.href ? "page" : undefined}
          >
            {item.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
