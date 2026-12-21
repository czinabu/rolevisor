import type { z } from "zod";
import type { TaskWeight } from "./providers";
import { coverLetterTask } from "./coverLetter";
import { formatTask } from "./formatReview";
import { interviewPrepTask } from "./interviewPrep";
import { recommendTask } from "./recommend";
import { suggestCompaniesTask } from "./suggestCompanies";
import { similarTitlesTask } from "./similarTitles";
import { suggestionsTask } from "./suggestions";
import { tailorTask } from "./tailor";

/**
 * One kind of AI request the app makes, like "tailor a resume". Tasks are
 * shared by the browser (which runs them on local models) and the server
 * (which runs them on Claude), so prompts live in one place.
 */
export interface Task<Input, Output> {
  /** Heavy tasks run on the main Claude model (Sonnet by default), light ones on the quick model. */
  weight: TaskWeight;
  system: string;
  user: (input: Input) => string;
  /** Checks the input before anything is sent. */
  input: z.ZodType<Input>;
  /** The shape the model must reply in. */
  output: z.ZodType<Output>;
  /** Tidies the answer after it arrives, e.g. with cleanAnswer() from writingStyle.ts. */
  clean?: (output: Output) => Output;
}

export function defineTask<Input, Output>(task: Task<Input, Output>) {
  return task;
}

/**
 * Every task the app can run, by name. Features add their task here.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const TASKS: Record<string, Task<any, any>> = {
  tailor: tailorTask,
  format: formatTask,
  recommend: recommendTask,
  coverLetter: coverLetterTask,
  suggestions: suggestionsTask,
  interviewPrep: interviewPrepTask,
  suggestCompanies: suggestCompaniesTask,
  similarTitles: similarTitlesTask,
};

export type TaskName = keyof typeof TASKS;
