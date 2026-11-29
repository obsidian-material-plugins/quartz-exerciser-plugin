import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { BuildCtx } from "@quartz-community/types";
import { afterEach, expect, it, vi } from "vitest";
import { loadViewerPayload } from "../src/model";
import type { ExerciseOutputExample, ExerciseViewerPayload } from "../src/types";

const roots: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) {
    const resolved = await fs.realpath(root);
    expect(path.dirname(resolved)).toBe(await fs.realpath(os.tmpdir()));
    expect(path.basename(resolved)).toMatch(/^quartz-output-/);
    await fs.rm(resolved, { recursive: true });
  }
});

const fixture = async (
  examples: ExerciseOutputExample[],
  files: Record<string, string> = {},
  policy: { exclude?: string[]; bypass?: boolean; limit?: number } = {},
) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "quartz-output-"));
  roots.push(root);
  const project = path.join(root, "assets/exercises/example");
  await fs.mkdir(project, { recursive: true });
  for (const [name, content] of Object.entries({ "main.py": "ok\n", ...files })) {
    await fs.mkdir(path.dirname(path.join(project, name)), { recursive: true });
    await fs.writeFile(path.join(project, name), content);
  }
  const manifest = {
    version: 1,
    files: { "hide-from-preview": ["expected/**"], "exclude-from-quartz": policy.exclude ?? [] },
    preview: { "ignore-size-limit": policy.bypass ?? false },
    outputs: [{ source: "main.py", examples }],
  };
  await fs.writeFile(path.join(project, ".exercise.yml"), JSON.stringify(manifest));
  const ctx = {
    argv: { directory: root },
    cfg: { configuration: { baseUrl: "example.test/notes", locale: "en" } },
  } as unknown as BuildCtx;
  const load = async () => {
    const result = await loadViewerPayload(
      ctx,
      { exercise: "example", "word-wrap": true },
      { exerciseRoot: "assets/exercises", defaultPreviewLimitBytes: policy.limit ?? 1024 },
    );
    expect(result).not.toHaveProperty("error");
    return result as ExerciseViewerPayload;
  };
  return { root, project, manifest, ctx, load };
};

it("preserves explicit empty inline/file text instead of replacing it with a fallback", async () => {
  const f = await fixture(
    [
      { type: "normal", content: "", fallback: "wrong" },
      { type: "normal", "content-file": "expected/empty.txt", fallback: "wrong" },
      { type: "file", file: "expected/empty.txt", fallback: "wrong" },
    ],
    { "expected/empty.txt": "" },
  );
  const payload = await f.load();
  expect(
    payload.outputs[0]!.examples.map((e) => [
      e.state,
      "resolvedContent" in e ? e.resolvedContent : null,
      "fallbackUsed" in e ? e.fallbackUsed : null,
    ]),
  ).toEqual([
    ["text", "", false],
    ["text", "", false],
    ["text", "", false],
  ]);
  expect(JSON.stringify(payload.outputs)).not.toContain("wrong");
});

it("reads explicit hidden references and preserves whitespace, newlines and normalized paths", async () => {
  const f = await fixture([{ type: "stderr", "content-file": "./expected\\out.txt" }], {
    "expected/out.txt": " a \r\n\n",
  });
  const payload = await f.load();
  expect(payload.files.map((f) => f.path)).toEqual(["main.py"]);
  expect(payload.outputs[0]!.examples[0]).toMatchObject({
    state: "text",
    resolvedContent: " a \r\n\n",
    fallbackUsed: false,
  });
});

it("keeps missing text distinct from authored empty and nonempty fallbacks", async () => {
  const f = await fixture([
    { type: "normal", "content-file": "missing.txt" },
    { type: "file", file: "missing.txt", fallback: "" },
    { type: "normal", "content-file": "missing.txt", fallback: "authored" },
  ]);
  expect((await f.load()).outputs[0]!.examples).toMatchObject([
    { state: "unavailable", issue: expect.stringContaining("missing") },
    { state: "text", resolvedContent: "", fallbackUsed: true },
    { state: "text", resolvedContent: "authored", fallbackUsed: true },
  ]);
});

it("never reads excluded references or offers links or fallback text for them", async () => {
  const f = await fixture(
    [
      { type: "normal", "content-file": "secret.txt", fallback: "wrong" },
      { type: "file", file: "secret.png", fallback: "wrong" },
      { type: "normal", "content-file": ".exercise.yml", fallback: "wrong" },
    ],
    { "secret.txt": "PRIVATE", "secret.png": "PRIVATE" },
    { exclude: ["secret.*"] },
  );
  const reads = vi.spyOn(fs, "readFile");
  const payload = await f.load();
  expect(payload.outputs[0]!.examples.every((e) => e.state === "unavailable")).toBe(true);
  expect(reads.mock.calls.some((args) => /secret\./.test(String(args[0])))).toBe(false);
  expect(JSON.stringify(payload)).not.toMatch(/PRIVATE|wrong/);
  expect(payload.outputs[0]!.examples.every((example) => !("publicUrl" in example))).toBe(true);
});

it("checks reference size before reading and honors an explicit project bypass", async () => {
  const examples: ExerciseOutputExample[] = [
    { type: "normal", "content-file": "expected/big.txt" },
    { type: "file", file: "expected/big.txt", fallback: "" },
  ];
  const limited = await fixture(
    examples,
    { "expected/big.txt": "large expected output" },
    { limit: 8 },
  );
  const reads = vi.spyOn(fs, "readFile");
  expect((await limited.load()).outputs[0]!.examples).toMatchObject([
    { state: "unavailable", issue: expect.stringContaining("limit") },
    { state: "text", resolvedContent: "", fallbackUsed: true },
  ]);
  expect(reads.mock.calls.some((args) => String(args[0]).endsWith("big.txt"))).toBe(false);
  const bypass = await fixture(
    examples,
    { "expected/big.txt": "large expected output" },
    { limit: 8, bypass: true },
  );
  expect((await bypass.load()).outputs[0]!.examples).toMatchObject([
    { state: "text", resolvedContent: "large expected output", fallbackUsed: false },
    { state: "text", resolvedContent: "large expected output", fallbackUsed: false },
  ]);
});

it("distinguishes media from comparable text and never decodes a media reference as text", async () => {
  const f = await fixture(
    [
      { type: "file", file: "expected/result.png" },
      { type: "normal", "content-file": "expected/result.png", fallback: "image summary" },
    ],
    { "expected/result.png": "binary bytes" },
  );
  const reads = vi.spyOn(fs, "readFile");
  expect((await f.load()).outputs[0]!.examples).toMatchObject([
    {
      state: "media",
      kind: "image",
      publicUrl: expect.stringMatching(
        /^\/notes\/exercise-downloads\/[a-f0-9]{64}\/[a-f0-9]{64}\.png$/,
      ),
    },
    { state: "text", resolvedContent: "image summary", fallbackUsed: true },
  ]);
  expect(reads.mock.calls.some((args) => String(args[0]).endsWith("result.png"))).toBe(false);
});

it("does not publish output payloads associated with excluded or hidden source files", async () => {
  const f = await fixture(
    [],
    { "hidden.py": "source", "secret.py": "source" },
    { exclude: ["secret.py"] },
  );
  f.manifest.files["hide-from-preview"].push("hidden.py");
  f.manifest.outputs.push(
    { source: "hidden.py", examples: [{ type: "normal", content: "hidden output" }] },
    { source: "secret.py", examples: [{ type: "normal", content: "excluded output" }] },
  );
  await fs.writeFile(path.join(f.project, ".exercise.yml"), JSON.stringify(f.manifest));
  expect((await f.load()).outputs).toEqual([]);
});

it("rejects expected-file directory links and project directory escapes without reading outside content", async () => {
  const f = await fixture([{ type: "normal", "content-file": "linked/secret.txt" }]);
  const outside = path.join(f.root, "outside");
  await fs.mkdir(outside);
  await fs.writeFile(path.join(outside, "secret.txt"), "PRIVATE");
  await fs.symlink(
    outside,
    path.join(f.project, "linked"),
    process.platform === "win32" ? "junction" : "dir",
  );
  const reads = vi.spyOn(fs, "readFile");
  expect((await f.load()).outputs[0]!.examples[0]).toMatchObject({ state: "unavailable" });
  expect(reads.mock.calls.some((args) => /secret\.txt$/.test(String(args[0])))).toBe(false);
  await fs.symlink(
    outside,
    path.join(f.root, "assets/exercises/escape"),
    process.platform === "win32" ? "junction" : "dir",
  );
  expect(
    await loadViewerPayload(
      f.ctx,
      { exercise: "escape", "word-wrap": true },
      { exerciseRoot: "assets/exercises", defaultPreviewLimitBytes: 1024 },
    ),
  ).toEqual({ error: "invalid" });
});

it("reports unreadable files independently and uses only an explicitly authored fallback", async () => {
  const f = await fixture(
    [
      { type: "normal", "content-file": "expected/out.txt" },
      { type: "normal", "content-file": "expected/out.txt", fallback: "safe" },
    ],
    { "expected/out.txt": "unreadable" },
  );
  const original = fs.readFile.bind(fs);
  vi.spyOn(fs, "readFile").mockImplementation(((
    file: Parameters<typeof fs.readFile>[0],
    ...args: unknown[]
  ) =>
    String(file).endsWith("out.txt")
      ? Promise.reject(new Error("Read denied"))
      : Reflect.apply(original, fs, [file, ...args])) as typeof fs.readFile);
  expect((await f.load()).outputs[0]!.examples).toMatchObject([
    { state: "unavailable", issue: expect.stringContaining("Could not read") },
    { state: "text", resolvedContent: "safe", fallbackUsed: true },
  ]);
});
