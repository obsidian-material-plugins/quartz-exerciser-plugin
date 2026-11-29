import { createHash } from "node:crypto";
import path from "node:path";

export const DOWNLOAD_ROOT = "exercise-downloads";
const identity = (value: string): string => createHash("sha256").update(value).digest("hex");

/** Owned raw-file routes must survive Quartz slugging without changing identity. */
export const exerciseDownloadPath = (exercise: string, relative: string): string => {
  let extension = path.posix.extname(relative).toLowerCase();
  if (extension === ".md" || extension === ".html") extension = ".txt";
  if (!/^\.[a-z0-9]{1,12}$/.test(extension)) extension = ".bin";
  return `${DOWNLOAD_ROOT}/${identity(exercise)}/${identity(relative)}${extension}`;
};
