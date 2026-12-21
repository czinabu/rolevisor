"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useDueCount } from "@/lib/applications";

/**
 * The four places a busy job seeker goes, in the order they use them. Role finder lives under
 * Find jobs, and settings sit behind the gear, since both are set once and rarely revisited.
 */
const LINKS = [
  { href: "/today", label: "Today", also: [] as string[] },
  { href: "/job-search", label: "Find jobs", also: ["/role-finder"] },
  { href: "/tailor", label: "Tailor", also: [] as string[] },
  { href: "/applications", label: "Applications", also: [] as string[] },
];

function GearIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

/** The top navigation, with the current page highlighted. Fits on a phone without scrolling. */
export function NavLinks() {
  const pathname = usePathname();
  // Follow-ups that have come due, shown on the Applications link from any page.
  const due = useDueCount();
  const base = "shrink-0 rounded-lg px-2 py-1.5 whitespace-nowrap transition min-[360px]:px-2.5 sm:px-3";
  const idle = "text-muted hover:bg-foreground/5 hover:text-foreground";
  const current = "bg-card font-medium text-foreground";
  const settingsActive = pathname.startsWith("/settings");
  return (
    <div className="scroll-x -mx-2 flex items-center gap-0 text-sm min-[360px]:gap-0.5 sm:mx-0 sm:gap-1">
      {LINKS.map(({ href, label, also }) => {
        const active = [href, ...also].some((p) => pathname.startsWith(p));
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`${base} ${active ? current : idle}`}
          >
            {label}
            {href === "/applications" && due > 0 && (
              <span
                className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-xs font-medium text-on-accent"
                title={`${due} follow-up${due === 1 ? "" : "s"} due`}
              >
                {due}
                <span className="sr-only"> follow-up{due === 1 ? "" : "s"} due</span>
              </span>
            )}
          </Link>
        );
      })}
      <Link
        href="/settings"
        aria-label="Settings"
        title="Settings"
        aria-current={settingsActive ? "page" : undefined}
        className={`ml-auto inline-flex items-center rounded-lg p-1.5 transition sm:ml-1 ${settingsActive ? current : idle}`}
      >
        <GearIcon />
      </Link>
    </div>
  );
}
