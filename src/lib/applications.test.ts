import { describe, expect, it } from "vitest";
import { addDays, ago, findLogged, followUpIcs, isDue, linkKey, markApplied, newApplication, parseImport, toCsv, upsertJob } from "./applications";

describe("addDays", () => {
  it("adds across month and year ends", () => {
    expect(addDays("2026-11-11", 7)).toBe("2026-11-18");
    expect(addDays("2026-12-28", 7)).toBe("2027-01-04");
    expect(addDays("2028-02-27", 2)).toBe("2028-02-29");
  });

  it("leaves a missing date empty", () => {
    expect(addDays("", 7)).toBe("");
  });
});

describe("isDue", () => {
  const app = newApplication({ company: "Acme", dateApplied: "2026-11-01", followUp: "2026-11-08" });

  it("is due on and after the follow-up date while waiting to hear", () => {
    expect(isDue(app, "2026-11-07")).toBe(false);
    expect(isDue(app, "2026-11-08")).toBe(true);
    expect(isDue({ ...app, status: "heard_back" }, "2026-11-20")).toBe(true);
  });

  it("stops once there's an answer or no date", () => {
    expect(isDue({ ...app, status: "interview" }, "2026-11-20")).toBe(false);
    expect(isDue({ ...app, status: "rejected" }, "2026-11-20")).toBe(false);
    expect(isDue({ ...app, followUp: "" }, "2026-11-20")).toBe(false);
  });
});

describe("ago", () => {
  it("reads naturally", () => {
    expect(ago("2026-11-11", "2026-11-11")).toBe("today");
    expect(ago("2026-11-10", "2026-11-11")).toBe("yesterday");
    expect(ago("2026-11-01", "2026-11-11")).toBe("10 days ago");
  });
});

describe("followUpIcs", () => {
  it("makes an all-day event on the follow-up date", () => {
    const ics = followUpIcs(
      newApplication({ id: "x1", company: "Bean, Leaf; Co", role: "Barista", followUp: "2026-11-18" }),
      new Date("2026-11-11T12:00:00Z"),
    );
    expect(ics).toContain("DTSTART;VALUE=DATE:20261118\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20261119\r\n");
    expect(ics).toContain("SUMMARY:Follow up: Barista at Bean\\, Leaf\\; Co\r\n");
    expect(ics).toContain("DTSTAMP:20261111T120000Z");
  });
});

describe("export and import", () => {
  const saved = newApplication({
    company: "Acme",
    role: "Analyst",
    resume: "## Experience\n- Did things",
    coverLetter: "Dear team,",
    jobPosting: "Analyst at Acme",
  });

  it("keeps the saved resume, letter and posting in a JSON backup", () => {
    const [back] = parseImport(JSON.stringify([saved]), "job-applications.json");
    expect(back).toEqual(saved);
  });

  it("reads older backups that have no saved files", () => {
    const [back] = parseImport(JSON.stringify([{ company: "Old Co", status: "Interview" }]), "a.json");
    expect(back).toMatchObject({ company: "Old Co", status: "interview", resume: "", coverLetter: "" });
  });

  it("keeps the CSV to the summary columns", () => {
    expect(toCsv([saved]).split("\r\n")[0]).toBe("company,role,link,dateApplied,status,followUp,notes");
  });
});

describe("linkKey", () => {
  it("treats the same posting link the same way however it's written", () => {
    expect(linkKey("https://www.Jobs.Lever.co/acme/123/?utm_source=x#apply")).toBe("jobs.lever.co/acme/123");
    expect(linkKey("jobs.lever.co/acme/123")).toBe("jobs.lever.co/acme/123");
    expect(linkKey("")).toBe("");
  });
});

describe("findLogged and upsertJob", () => {
  const job = { company: "Acme", role: "Data Analyst", link: "https://jobs.lever.co/acme/123" };

  it("adds a new job as ready to apply, with no applied date", () => {
    const { apps, app, added } = upsertJob([], { ...job, resume: "R1", coverLetter: "L1" });
    expect(added).toBe(true);
    expect(apps).toHaveLength(1);
    expect(app.status).toBe("ready");
    expect(app.dateApplied).toBe("");
    expect(app.resume).toBe("R1");
  });

  it("refreshes the kit on a job still ready to apply instead of adding it twice", () => {
    const first = upsertJob([], { ...job, resume: "R1", coverLetter: "L1" });
    const again = upsertJob(first.apps, { ...job, link: "jobs.lever.co/acme/123/", resume: "R2", coverLetter: "L2" });
    expect(again.added).toBe(false);
    expect(again.apps).toHaveLength(1);
    expect(again.app.resume).toBe("R2");
  });

  it("keeps what was sent once the job is applied", () => {
    const sent = markApplied(upsertJob([], { ...job, resume: "R1" }).app, "2026-12-01");
    const again = upsertJob([sent], { ...job, resume: "R2" });
    expect(again.app.resume).toBe("R1");
    expect(again.app.status).toBe("applied");
  });

  it("falls back to company and title when a saved entry has no link", () => {
    const old = newApplication({ company: "acme", role: "data analyst" });
    expect(findLogged([old], job)?.id).toBe(old.id);
    const otherLink = newApplication({ ...job, link: "https://jobs.lever.co/acme/999" });
    expect(findLogged([otherLink], job)).toBeUndefined();
  });
});

describe("markApplied", () => {
  it("dates it and sets a follow-up a week out", () => {
    const app = markApplied(newApplication({ company: "Acme", status: "ready", dateApplied: "" }), "2026-12-21");
    expect(app).toMatchObject({ status: "applied", dateApplied: "2026-12-21", followUp: "2026-12-28" });
  });
});

describe("follow-up calendar and email", () => {
  const app = newApplication({ company: "Acme", role: "Barista", link: "https://acme.com/j/1", dateApplied: "2026-12-21", followUp: "2026-12-28" });

  it("builds a Google Calendar link for the follow-up day with the draft included", async () => {
    const { googleCalendarUrl } = await import("./followUp");
    const url = new URL(googleCalendarUrl(app));
    expect(url.searchParams.get("dates")).toBe("20261228/20261229");
    expect(url.searchParams.get("text")).toBe("Follow up: Barista at Acme");
    expect(url.searchParams.get("details")).toContain("Subject: Following up on my application for Barista");
    expect(googleCalendarUrl({ ...app, followUp: "" })).toBe("");
  });

  it("drafts an email and a mailto link, and puts the draft in the .ics", async () => {
    const { followUpEmail, followUpMailto } = await import("./followUp");
    expect(followUpEmail(app).body).toContain("applied for Barista at Acme on 2026-12-21");
    expect(followUpMailto(app)).toMatch(/^mailto:\?subject=Following%20up/);
    expect(followUpIcs(app)).toContain("Draft follow-up email");
  });
});
