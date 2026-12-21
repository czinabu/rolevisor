"use client";

import { useEffect, useRef } from "react";
import { bookmarkletCode } from "@/lib/sendJob";

/**
 * Setup for the "Send to Rolevisor" bookmarklet: drag the button to the bookmarks bar, then click it
 * on any job page. Everything happens in the browser; nothing is stored on a server.
 */
export function SendJobSetup({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const link = useRef<HTMLAnchorElement>(null);
  // React refuses javascript: links in JSX, so the address is set on the element directly.
  useEffect(() => {
    link.current?.setAttribute("href", bookmarkletCode(window.location.origin));
  }, []);

  return (
    <details className="card p-4 text-sm" open={defaultOpen}>
      <summary className="cursor-pointer font-medium">Send any job page to Rolevisor</summary>
      <div className="mt-3 space-y-3 text-muted">
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            Drag this button to your bookmarks bar (show it with Ctrl+Shift+B, or Cmd+Shift+B on a Mac):{" "}
            <a
              ref={link}
              onClick={(e) => e.preventDefault()}
              className="btn-secondary inline-block cursor-grab"
              draggable
            >
              Send to Rolevisor
            </a>
          </li>
          <li>Open a job on LinkedIn, Indeed, a company careers page, or anywhere else.</li>
          <li>Click the bookmark. Rolevisor opens with the posting filled in, ready to tailor.</li>
        </ol>
        <p>
          It sends the page&apos;s link and text (or just the part you highlighted) to this site in the
          address, which never reaches a server, so this works on pages Rolevisor can&apos;t read by link.
          Highlight the job description first if the page has a lot of other text. On a phone, bookmarklets
          are fiddly; paste the link or text instead.
        </p>
      </div>
    </details>
  );
}
