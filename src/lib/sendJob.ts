/**
 * "Send to Rolevisor" bookmarklet. Clicked on any job page, it opens Rolevisor's Tailor page with
 * the page's link, title, and text in the URL's #fragment. A fragment is never sent to a server,
 * so nothing is stored or even received by Rolevisor: the Tailor page reads it in the browser.
 */
export const SEND_PREFIX = "#job=";
/** Long pages are cut so the address stays within what browsers accept. */
export const MAX_SENT_TEXT = 15000;

export interface SentJob {
  link: string;
  title: string;
  text: string;
}

/** The code the bookmarklet runs on the job page. Plain ES5 so any page and browser can run it. */
export function bookmarkletCode(origin: string): string {
  const code = `(function(){
var s=String(window.getSelection?window.getSelection():"").trim();
var e=document.querySelector("main,article,[role=main]");
var t=s.length>200?s:((e&&e.innerText&&e.innerText.length>500?e.innerText:document.body.innerText)||"");
var j={l:location.href,t:document.title,x:t.replace(/\\n{3,}/g,"\\n\\n").slice(0,${MAX_SENT_TEXT})};
window.open(${JSON.stringify(origin)}+"/tailor${SEND_PREFIX}"+encodeURIComponent(JSON.stringify(j)),"_blank");
})();`;
  return "javascript:" + code.replace(/\n/g, "");
}

/** Reads a location hash made by the bookmarklet, or null if it isn't one. */
export function parseSentJob(hash: string): SentJob | null {
  if (!hash.startsWith(SEND_PREFIX)) return null;
  try {
    const raw = JSON.parse(decodeURIComponent(hash.slice(SEND_PREFIX.length))) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    const text = str(raw.x).trim();
    if (!text) return null;
    return { link: str(raw.l), title: str(raw.t).trim(), text };
  } catch {
    return null;
  }
}
