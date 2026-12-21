import { z } from "zod";
import { aboutText } from "./coverLetter";
import { BackgroundSchema } from "./tailor";
import type { Task } from "./tasks";
import { WRITING_STYLE, cleanAnswer } from "./writingStyle";

export const InterviewPrepRequestSchema = z.object({
  resume: z.string().trim().min(1, "Add your resume first."),
  background: BackgroundSchema,
  jobPosting: z.string().trim().min(1, "This job has no saved posting to prepare from."),
  company: z.string().optional(),
  role: z.string().optional(),
});
export type InterviewPrepRequest = z.infer<typeof InterviewPrepRequestSchema>;

export const InterviewPrepResultSchema = z.object({
  questions: z
    .array(
      z.object({
        question: z.string().describe("A question this interviewer is likely to ask for this job."),
        why: z.string().describe("What the interviewer is really checking, in one short sentence."),
        answer: z
          .string()
          .describe(
            "A suggested answer in the first person, built only from the resume and background. Two to five sentences.",
          ),
      }),
    )
    .describe("Eight likely interview questions, most likely first: a mix of role, experience, and behavioral questions."),
  screening: z
    .array(
      z.object({
        question: z.string().describe("A common application or recruiter screening question."),
        answer: z
          .string()
          .describe(
            "A short draft answer. When the answer is a personal fact or choice the materials don't show, write a template with a clear [placeholder] instead of a guess.",
          ),
        needsYou: z
          .boolean()
          .describe("True when only the person can answer it (salary, work authorization, dates, relocation)."),
      }),
    )
    .describe("The common screening questions, including the ones only the person can answer."),
  askThem: z.array(z.string()).describe("Four good questions for the person to ask the interviewer about this job."),
  notes: z.array(z.string()).describe("Up to 3 short heads-ups, such as a gap in the resume to be ready to explain."),
});
export type InterviewPrepResult = z.infer<typeof InterviewPrepResultSchema>;

const SYSTEM = `You are an experienced career coach preparing a job seeker for interviews and application screening questions for one specific job.

Honesty comes first. Answers use only facts from the person's resume, background, and education details. Never invent employers, titles, dates, numbers, achievements, or skills. If a question asks about something the materials don't show, say so honestly in the answer and point to the closest real experience, or note it in "notes". Never claim a degree the person hasn't finished.

Interview questions: write eight questions this job's interviewer is likely to ask, based on the posting's duties and requirements. Mix questions about the role, the person's background, and behavioral ones ("tell me about a time..."). For behavioral answers, use a real example from the resume with the situation, what the person did, and the result when the materials give one. If the materials don't give a number, don't make one up.

Screening questions: always cover these, in this order: why this company, why this role, tell me about yourself (a 30 second version), salary expectations, work authorization or visa sponsorship, earliest start date, notice period or current employment, willingness to relocate or work on site, and how you heard about the job.
- For "why this company" and "why this role", use only what the posting says about the company and the work. Never invent facts about the company. If the posting says little, leave a [placeholder] for something specific the person admires.
- For salary expectations, work authorization, start date, notice period, relocation, and how they heard about the job, the answer belongs to the person. Write a short template with a [placeholder] they fill in (for salary: a template like "Based on the role and my experience, I'm looking for [range]. I'm open to discussing it." and suggest in the template that they research the market range first). Set needsYou to true. Never guess a number, a visa status, a date, or a city.

Also give four thoughtful questions for the person to ask the interviewer, specific to this job, and up to three short notes.

Answers should sound like the person talking: plain, specific, first person, no scripts that read like a speech.

${WRITING_STYLE}`;

export const interviewPrepTask: Task<InterviewPrepRequest, InterviewPrepResult> = {
  weight: "heavy",
  system: SYSTEM,
  user: ({ resume, background, jobPosting, company, role }) => `<resume>
${resume.trim()}
</resume>

${aboutText(background)}
${company?.trim() || role?.trim() ? `\n<job_details>\nCompany: ${company?.trim() || "(not given)"}\nRole: ${role?.trim() || "(not given)"}\n</job_details>\n` : ""}
<job_posting>
${jobPosting.trim()}
</job_posting>

Prepare this person for interviews and screening questions for this job.`,
  input: InterviewPrepRequestSchema,
  output: InterviewPrepResultSchema,
  clean: (result) => {
    const cleaned = cleanAnswer(result, { keep: ["question"] });
    // Only the person can answer these, so they always count as needing them.
    return {
      ...cleaned,
      screening: cleaned.screening.map((s) => ({ ...s, needsYou: s.needsYou || /\[[^\]]+\]/.test(s.answer) })),
    };
  },
};

/** Prep already made, kept in this browser by application id so the log's own data stays untouched. */
export const INTERVIEW_PREP_KEY = "job-helper:interview-prep";

export function loadPrep(): Record<string, InterviewPrepResult> {
  try {
    const parsed = JSON.parse(localStorage.getItem(INTERVIEW_PREP_KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(([, v]) => InterviewPrepResultSchema.safeParse(v).success),
    ) as Record<string, InterviewPrepResult>;
  } catch {
    return {};
  }
}

export function savePrep(id: string, prep: InterviewPrepResult | null) {
  try {
    const all = loadPrep();
    if (prep) all[id] = prep;
    else delete all[id];
    localStorage.setItem(INTERVIEW_PREP_KEY, JSON.stringify(all));
  } catch {
    // Storage can be blocked; the prep still shows until the page closes.
  }
}

/** The prep as plain text, for copying into notes or a document. */
export function prepToText(prep: InterviewPrepResult): string {
  const block = (title: string, lines: string[]) => (lines.length ? `${title}\n\n${lines.join("\n\n")}` : "");
  return [
    block(
      "LIKELY INTERVIEW QUESTIONS",
      prep.questions.map((q) => `Q: ${q.question}\nWhat they're checking: ${q.why}\nA: ${q.answer}`),
    ),
    block(
      "SCREENING QUESTIONS",
      prep.screening.map((s) => `Q: ${s.question}\nA: ${s.answer}`),
    ),
    block("QUESTIONS TO ASK THEM", prep.askThem.map((q) => `- ${q}`)),
    block("HEADS-UP", prep.notes.map((n) => `- ${n}`)),
  ]
    .filter(Boolean)
    .join("\n\n\n");
}
