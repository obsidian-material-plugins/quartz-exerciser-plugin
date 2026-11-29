export type OutputType = "normal" | "stderr" | "raw" | "file";

export interface ExerciseFenceConfig {
  exercise: string;

  entrypoint?: string;
  "word-wrap": boolean;
}

export interface ExerciseFilePolicies {
  "hide-from-preview": string[];
  "exclude-from-quartz": string[];
}

export interface ExerciseOutputExample {
  label?: string;
  type: OutputType;
  "content-file"?: string;
  content?: string;
  file?: string;
  fallback?: string;
}

export interface ExerciseOutputAssociation {
  source: string;
  heading?: string;
  examples: ExerciseOutputExample[];
}

export interface ExerciseHighlightRange {
  lines: string;
  note?: string;
  accent?: string;
}

export interface ExerciseHighlight {
  source: string;
  ranges: ExerciseHighlightRange[];
}

export interface ExerciseAnnotation {
  source: string;
  line: number;
  text: string;
  "inject-into-export": boolean;
}

export interface ExerciseManifest {
  version: 1;
  files: ExerciseFilePolicies;
  preview: { "ignore-size-limit": boolean };
  outputs: ExerciseOutputAssociation[];
  highlights: ExerciseHighlight[];
  annotations: ExerciseAnnotation[];
}

export interface QuartzExerciserOptions {
  exerciseRoot: "assets/exercises";
  defaultPreviewLimitBytes: number;
  settingsNoteConventionPath?: string;
}

export interface ExerciseViewerFile {
  path: string;
  basename: string;
  size: number;
  kind: "text" | "image" | "audio" | "video" | "pdf" | "binary" | "oversized";
  language?: string;
  content?: string;
  publicUrl?: string;
  mime?: string;
}

export type ResolvedOutputExample = {
  label: string;
  type: OutputType;
  source: string;
} & (
  | { state: "text"; resolvedContent: string; fallbackUsed: boolean }
  | { state: "media"; publicUrl: string; file: string; kind: ExerciseViewerFile["kind"] }
  | { state: "unavailable"; issue: string }
);

export interface ResolvedOutputAssociation {
  source: string;
  heading: string;
  examples: ResolvedOutputExample[];
}

export interface ExerciseViewerPayload {
  exercise: string;

  entrypoint: string;
  wordWrap: boolean;
  zipUrl: string;
  locale: "en" | "fi";
  files: ExerciseViewerFile[];
  outputs: ResolvedOutputAssociation[];
  highlights: ExerciseHighlight[];
  annotations: ExerciseAnnotation[];
}
