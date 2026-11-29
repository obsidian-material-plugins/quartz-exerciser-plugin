import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { zipSync } from "fflate";
import type { BuildCtx, FilePath, QuartzEmitterPlugin } from "@quartz-community/types";
import { EXERCISE_ROOT, normalizeExerciseName, readExerciseManifest } from "./config";
import { injectAnnotations, listExercisePaths, matchesAny } from "./model";
import { exerciseDownloadPath } from "./downloads";
import type { QuartzExerciserOptions } from "./types";

const defaults: QuartzExerciserOptions = {
  exerciseRoot: EXERCISE_ROOT,
  defaultPreviewLimitBytes: 50 * 1024 * 1024,
};

const writeOutput = async (
  outputRoot: string,
  relative: string,
  bytes: Uint8Array,
): Promise<FilePath> => {
  relative = path.normalize(relative);
  await fs.mkdir(outputRoot, { recursive: true });
  const realRoot = await fs.realpath(outputRoot);
  let directory = outputRoot;
  let expected = realRoot;
  for (const segment of path.dirname(relative).split(path.sep)) {
    directory = path.join(directory, segment);
    expected = path.join(expected, segment);
    await fs.mkdir(directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    });
    if ((await fs.realpath(directory)) !== expected)
      throw new Error("Exercise destination must stay inside the output directory.");
  }
  const destination = path.join(outputRoot, relative);
  const existing = await fs.lstat(destination).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (existing && (!existing.isFile() || existing.isSymbolicLink()))
    throw new Error("Exercise destination must be a regular file.");
  await fs.writeFile(destination, bytes);
  return destination.replace(/\\/g, "/") as FilePath;
};

const emitExerciseOutputs = async (
  contentRoot: string,
  outputRoot: string,
  includeRawFiles: boolean,
): Promise<FilePath[]> => {
  const root = path.resolve(contentRoot, EXERCISE_ROOT);
  const emitted: FilePath[] = [];
  let exercises;
  try {
    exercises = await fs.readdir(root, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emitted;
    throw error;
  }
  for (const exercise of exercises.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!exercise.isDirectory() || !normalizeExerciseName(exercise.name)) continue;
    const directory = path.join(root, exercise.name);
    if (
      (await fs.realpath(directory)) !==
      path.join(await fs.realpath(contentRoot), EXERCISE_ROOT, exercise.name)
    )
      throw new Error("Exercise archive source must stay inside the content directory.");
    const manifest = await readExerciseManifest(directory);
    const archiveEntries: Record<string, Uint8Array> = {};
    for (const relative of await listExercisePaths(directory)) {
      if (matchesAny(relative, manifest.files["exclude-from-quartz"])) continue;
      const source = new Uint8Array(
        await fs.readFile(path.join(directory, ...relative.split("/"))),
      );
      const exported = injectAnnotations(source, relative, manifest.annotations);
      archiveEntries[`${exercise.name}/${relative}`] = exported;
      if (includeRawFiles)
        emitted.push(
          await writeOutput(outputRoot, exerciseDownloadPath(exercise.name, relative), exported),
        );
    }
    emitted.push(
      await writeOutput(
        outputRoot,
        path.join("exercises", `${exercise.name}.zip`),
        zipSync(archiveEntries, { level: 6 }),
      ),
    );
  }
  return emitted;
};

export const emitExerciseArchives = (
  contentRoot: string,
  outputRoot: string,
): Promise<FilePath[]> => emitExerciseOutputs(contentRoot, outputRoot, false);

export const emitter: QuartzEmitterPlugin<Partial<QuartzExerciserOptions>> = (userOptions) => {
  const options = { ...defaults, ...userOptions };
  if (options.exerciseRoot !== EXERCISE_ROOT) options.exerciseRoot = EXERCISE_ROOT;
  // Only this instance's exact outputs may be retired. Never scan/delete other files.
  const owned = new WeakMap<BuildCtx, { root: string; files: Map<string, string> }>();
  const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const emit = async (ctx: BuildCtx, retire: boolean): Promise<FilePath[]> => {
    const root = path.resolve(ctx.argv.output);
    const previous = owned.get(ctx);
    const emitted = await emitExerciseOutputs(ctx.argv.directory, ctx.argv.output, true);
    const current = new Map<string, string>();
    for (const file of emitted) current.set(path.resolve(file), hash(await fs.readFile(file)));
    if (retire && previous?.root === root) {
      for (const [file, expected] of previous.files) {
        if (current.has(file)) continue;
        const stat = await fs.lstat(file).catch((error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT") return null;
          throw error;
        });
        if (!stat) continue;
        if (
          !stat.isFile() ||
          stat.isSymbolicLink() ||
          (await fs.realpath(path.dirname(file))) !==
            path.join(await fs.realpath(root), path.dirname(path.relative(root, file))) ||
          hash(await fs.readFile(file)) !== expected
        )
          throw new Error(
            "A retired exercise output changed outside this emitter; it was preserved.",
          );
        await fs.unlink(file);
      }
    }
    owned.set(ctx, { root, files: current });
    return emitted;
  };
  return {
    name: "ExerciseArchiveEmitter",
    async emit(ctx) {
      return emit(ctx, false);
    },
    async *partialEmit(ctx) {
      for (const filePath of await emit(ctx, true)) {
        yield filePath;
      }
    },
  };
};
