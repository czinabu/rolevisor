"use client";

import type JSZip from "jszip";
import { downloadStem } from "./companyName";
import { normalizeUrl, type ProfileLinks } from "./profileLinks";
import { addProjectLinks, type ProjectLinks } from "./projectLinks";
import {
  makeLetterDocx,
  makeLetterPdf,
  makeResumeDocx,
  makeResumePdf,
  resumeForTemplate,
  type TemplateId,
} from "./resumeDoc";

/** What goes into one application's files. Shared by the kit card on Tailor and the batch on Job search. */
export interface KitFileInputs {
  /** The tailored resume as plain text. */
  resume: string;
  /** The cover letter, or "" if there isn't one. */
  letter: string;
  /** For the file names. */
  company: string;
  template: TemplateId;
  links: ProfileLinks;
  projectLinks: ProjectLinks;
}

export type KitFileKind = "resume" | "letter";
export type KitFileFormat = "pdf" | "docx";

/** File names without the extension, like "caleb-zinabu-acme" and "cover-letter-acme". */
export function kitFileStems(inputs: Pick<KitFileInputs, "resume" | "letter" | "company">) {
  return {
    resume: downloadStem("resume", inputs.resume, inputs.company),
    letter: downloadStem("letter", inputs.letter, inputs.company),
  };
}

/** Builds one file: the resume or the letter, as PDF or Word. Runs on the device. */
export async function buildKitFile(inputs: KitFileInputs, kind: KitFileKind, format: KitFileFormat): Promise<Blob> {
  const { template } = inputs;
  if (kind === "letter") {
    return format === "pdf" ? makeLetterPdf(inputs.letter, template) : makeLetterDocx(inputs.letter, template);
  }
  const urls = {
    linkedin: normalizeUrl(inputs.links.linkedin),
    github: normalizeUrl(inputs.links.github),
    website: normalizeUrl(inputs.links.website),
  };
  const body = addProjectLinks(resumeForTemplate(inputs.resume), inputs.projectLinks);
  return format === "pdf" ? makeResumePdf(body, template, urls) : makeResumeDocx(body, template, urls);
}

/**
 * Adds the resume and letter (when there is one), each as PDF and Word, to a zip. `folder` puts
 * them in a subfolder, for a company zip that holds more than one job.
 */
export async function addKitFiles(zip: JSZip, inputs: KitFileInputs, folder = ""): Promise<void> {
  const stems = kitFileStems(inputs);
  const kinds: KitFileKind[] = inputs.letter.trim() ? ["resume", "letter"] : ["resume"];
  const prefix = folder ? `${folder}/` : "";
  for (const kind of kinds) {
    for (const format of ["pdf", "docx"] as const) {
      zip.file(`${prefix}${stems[kind]}.${format}`, await buildKitFile(inputs, kind, format));
    }
  }
}
