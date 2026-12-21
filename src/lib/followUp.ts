import type { Application } from "./applications";

function addDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const what = (app: Application) => [app.role, app.company].filter(Boolean).join(" at ") || "job application";

/** A short, polite follow-up note, ready to send or edit. Browser-only: no AI call needed. */
export function followUpEmail(app: Application): { subject: string; body: string } {
  const role = app.role || "the open position";
  const company = app.company ? ` at ${app.company}` : "";
  const applied = app.dateApplied ? ` on ${app.dateApplied}` : "";
  return {
    subject: `Following up on my application for ${role}`,
    body: [
      "Hello,",
      "",
      `I applied for ${role}${company}${applied} and wanted to check in on the status of my application. I'm still very interested in the role and would be glad to share anything else that would help.`,
      "",
      "Thank you for your time, and I look forward to hearing from you.",
      "",
      "[Your name]",
    ].join("\n"),
  };
}

/** Calendar event notes: the job link plus the drafted email, so the reminder carries the work. */
export function followUpDetails(app: Application): string {
  const { subject, body } = followUpEmail(app);
  const head = [app.dateApplied && `Applied ${app.dateApplied}.`, app.link].filter(Boolean).join("\n");
  return `${head ? `${head}\n\n` : ""}Draft follow-up email:\nSubject: ${subject}\n\n${body}`;
}

/** Opens a pre-filled event on the follow-up date in Google Calendar (all day). Empty without a date. */
export function googleCalendarUrl(app: Application): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(app.followUp)) return "";
  const day = app.followUp.replace(/-/g, "");
  const next = addDay(app.followUp).replace(/-/g, "");
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `Follow up: ${what(app)}`,
    dates: `${day}/${next}`,
    details: followUpDetails(app),
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

/** Opens the person's mail app with the draft filled in. Recipient is left for them to fill. */
export function followUpMailto(app: Application): string {
  const { subject, body } = followUpEmail(app);
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
