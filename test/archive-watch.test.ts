import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { BuildCtx, FilePath, StaticResources } from "@quartz-community/types";
import { emitter } from "../src/emitter";
import { loadViewerPayload } from "../src/model";

const roots: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) {
    const resolved = await fs.realpath(root);
    expect(path.dirname(resolved)).toBe(await fs.realpath(os.tmpdir()));
    expect(path.basename(resolved)).toMatch(/^exercise-archive-watch-/);
    await fs.rm(resolved, { recursive: true });
  }
});
const fixture = async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "exercise-archive-watch-"));
  roots.push(root);
  const content = path.join(root, "content");
  const project = path.join(content, "assets/exercises/example");
  const output = path.join(root, "public");
  await fs.mkdir(project, { recursive: true });
  await fs.writeFile(path.join(project, "main.py"), "ok\n");
  const ctx = { argv: { directory: content, output } } as unknown as BuildCtx;
  const plugin = emitter();
  const resources = { css: [], js: [], additionalHead: [] } as StaticResources;
  const full = async () => {
    const paths: FilePath[] = [];
    for await (const file of await plugin.emit(ctx, [], resources)) paths.push(file);
    return paths;
  };
  const partial = async () => {
    const result = await plugin.partialEmit!(ctx, [], resources, []);
    const paths: FilePath[] = [];
    if (result) for await (const file of result) paths.push(file);
    return paths;
  };
  return { root, content, project, output, ctx, plugin, full, partial, resources };
};

it("removes only owned ZIPs after project rename and deletion, matching a clean inventory", async () => {
  const f = await fixture();
  await f.full();
  await fs.writeFile(path.join(f.output, "exercises/unrelated.zip"), "Unrelated export");
  const renamed = path.join(f.content, "assets/exercises/renamed");
  await fs.rename(f.project, renamed);
  await f.partial();
  await expect(fs.stat(path.join(f.output, "exercises/example.zip"))).rejects.toThrow();
  expect(await fs.readFile(path.join(f.output, "exercises/unrelated.zip"), "utf8")).toBe(
    "Unrelated export",
  );
  const renamedArchive = await fs.readFile(path.join(f.output, "exercises/renamed.zip"));
  expect(renamedArchive.length).toBeGreaterThan(0);
  await fs.rm(renamed, { recursive: true });
  await f.partial();
  expect(await fs.readdir(path.join(f.output, "exercises"))).toEqual(["unrelated.zip"]);
});

it("does not delete stale-looking ZIPs that this emitter instance never produced", async () => {
  const f = await fixture();
  await fs.mkdir(path.join(f.output, "exercises"), { recursive: true });
  await fs.writeFile(path.join(f.output, "exercises/old.zip"), "User export");
  await f.partial();
  expect(await fs.readFile(path.join(f.output, "exercises/old.zip"), "utf8")).toBe("User export");
});

it("preserves externally changed retired ZIPs and reports the cleanup conflict", async () => {
  const f = await fixture();
  await f.full();
  const archive = path.join(f.output, "exercises/example.zip");
  await fs.writeFile(archive, "Changed externally");
  await fs.rm(f.project, { recursive: true });
  await expect(f.partial()).rejects.toThrow("changed outside this emitter");
  expect(await fs.readFile(archive, "utf8")).toBe("Changed externally");
});

it("propagates source inventory errors without retiring previous archives", async () => {
  const f = await fixture();
  await f.full();
  const archive = path.join(f.output, "exercises/example.zip");
  const before = await fs.readFile(archive);
  const original = fs.readdir.bind(fs);
  vi.spyOn(fs, "readdir").mockImplementation((async (...args: Parameters<typeof fs.readdir>) => {
    if (String(args[0]) === path.join(f.content, "assets/exercises"))
      throw Object.assign(new Error("Access denied"), { code: "EACCES" });
    return original(...args);
  }) as typeof fs.readdir);
  await expect(f.partial()).rejects.toThrow("Access denied");
  expect(await fs.readFile(archive)).toEqual(before);
});

it("keeps archive ownership separate between output roots and build contexts", async () => {
  const f = await fixture();
  await f.full();
  const archive = path.join(f.output, "exercises/example.zip");
  await fs.rm(f.project, { recursive: true });
  f.ctx.argv.output = path.join(f.root, "other-output");
  await f.partial();
  expect((await fs.stat(archive)).isFile()).toBe(true);
  f.ctx.argv.output = f.output;
  const otherContext = { argv: { ...f.ctx.argv } } as BuildCtx;
  const result = await f.plugin.partialEmit!(otherContext, [], f.resources, []);
  if (result)
    for await (const _file of result) {
      /* Drain the public generator. */
    }
  expect((await fs.stat(archive)).isFile()).toBe(true);
});

it("rejects linked archive destinations without writing outside the output root", async () => {
  const f = await fixture();
  const external = path.join(f.root, "external");
  await fs.mkdir(external);
  await fs.mkdir(f.output);
  await fs.symlink(
    external,
    path.join(f.output, "exercises"),
    process.platform === "win32" ? "junction" : "dir",
  );
  await expect(f.full()).rejects.toThrow("inside the output directory");
  expect(await fs.readdir(external)).toEqual([]);
});

it("rejects a linked source root before reading or archiving outside content", async () => {
  const f = await fixture();
  const external = path.join(f.root, "external-projects");
  await fs.rename(path.join(f.content, "assets/exercises"), external);
  await fs.symlink(
    external,
    path.join(f.content, "assets/exercises"),
    process.platform === "win32" ? "junction" : "dir",
  );
  await expect(f.full()).rejects.toThrow("inside the content directory");
  await expect(fs.stat(f.output)).rejects.toThrow();
});

it("rejects a retired ZIP replaced by a link and preserves its target", async () => {
  const f = await fixture();
  await f.full();
  const archive = path.join(f.output, "exercises/example.zip");
  const external = path.join(f.root, "external-directory");
  await fs.mkdir(external);
  await fs.writeFile(path.join(external, "keep.txt"), "Keep me");
  await fs.unlink(archive);
  await fs.symlink(external, archive, process.platform === "win32" ? "junction" : "dir");
  await fs.rm(f.project, { recursive: true });
  await expect(f.partial()).rejects.toThrow("changed outside this emitter");
  expect(await fs.readFile(path.join(external, "keep.txt"), "utf8")).toBe("Keep me");
});

it("emits byte-exact raw downloads for authored names and Markdown while enforcing policy", async () => {
  const f = await fixture();
  const project = path.join(f.content, "assets/exercises/MiXeD_Project");
  await fs.rename(f.project, project);
  const authored = {
    "Main File.py": Buffer.from('print("original")\r\n'),
    "notes.md": Buffer.from("# Raw Markdown\r\nKeep these bytes.\r\n"),
    "index.md": Buffer.from("# Project index\n"),
    "Plus+Hash#.txt": Buffer.from([0, 1, 2, 255]),
    "Percent%20.txt": Buffer.from("Percent\n"),
    "ää.txt": Buffer.from("Unicode\n"),
    "Picture Space.SVG": Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    "hidden.txt": Buffer.from("Hidden source\n"),
    "excluded.txt": Buffer.from("EXCLUDED\n"),
  };
  for (const [name, bytes] of Object.entries(authored))
    await fs.writeFile(path.join(project, name), bytes);
  await fs.writeFile(
    path.join(project, ".exercise.yml"),
    JSON.stringify({
      version: 1,
      files: { "hide-from-preview": ["hidden.txt"], "exclude-from-quartz": ["excluded.txt"] },
      annotations: [{ source: "main.py", line: 1, text: "Start here", "inject-into-export": true }],
    }),
  );
  const ctx = {
    argv: f.ctx.argv,
    cfg: { configuration: { baseUrl: "example.test/notes" } },
  } as unknown as BuildCtx;
  const payload = await loadViewerPayload(
    ctx,
    { exercise: "MiXeD_Project", "word-wrap": true },
    { exerciseRoot: "assets/exercises", defaultPreviewLimitBytes: 1024 },
  );
  if ("error" in payload) throw new Error(payload.error);
  expect(payload.files.some((file) => ["excluded.txt", "hidden.txt"].includes(file.path))).toBe(
    false,
  );
  const emitted = await f.full();
  const raws = emitted.filter((file) => file.includes("/exercise-downloads/"));
  expect(raws).toHaveLength(Object.keys(authored).length); // main.py replaces excluded.txt.
  for (const file of payload.files) {
    expect(file.publicUrl).toMatch(
      /^\/notes\/exercise-downloads\/[a-f0-9]{64}\/[a-f0-9]{64}\.[a-z0-9]+$/,
    );
    const destination = path.join(f.output, file.publicUrl!.slice("/notes/".length));
    if (file.path === "main.py")
      expect(await fs.readFile(destination, "utf8")).toBe("# Start here\nok\n");
    else
      expect(await fs.readFile(destination)).toEqual(authored[file.path as keyof typeof authored]);
  }
  const allBytes = await Promise.all(raws.map((file) => fs.readFile(file)));
  expect(allBytes.some((bytes) => bytes.equals(authored["hidden.txt"]))).toBe(true);
  expect(allBytes.some((bytes) => bytes.equals(authored["excluded.txt"]))).toBe(false);
  for (const [name, bytes] of Object.entries(authored))
    expect(await fs.readFile(path.join(project, name))).toEqual(bytes);
});

it("retires only owned unchanged raw files after policy changes and preserves unrelated files", async () => {
  const f = await fixture();
  await fs.writeFile(path.join(f.project, "notes.md"), "# Raw notes\n");
  const emitted = await f.full();
  const raws = emitted.filter((file) => file.includes("/exercise-downloads/"));
  let retired: FilePath | undefined;
  for (const file of raws)
    if ((await fs.readFile(file, "utf8")) === "# Raw notes\n") retired = file;
  expect(retired).toBeDefined();
  const unrelated = path.join(f.output, "exercise-downloads/unrelated.txt");
  await fs.writeFile(unrelated, "Keep unrelated");
  await fs.writeFile(
    path.join(f.project, ".exercise.yml"),
    "version: 1\nfiles:\n  exclude-from-quartz: [notes.md]\n",
  );
  await f.partial();
  await expect(fs.stat(retired!)).rejects.toThrow();
  expect(await fs.readFile(unrelated, "utf8")).toBe("Keep unrelated");
});

it("preserves changed retired raw output and reports the conflict", async () => {
  const f = await fixture();
  const raw = (await f.full()).find((file) => file.includes("/exercise-downloads/"))!;
  await fs.writeFile(raw, "External change");
  await fs.unlink(path.join(f.project, "main.py"));
  await expect(f.partial()).rejects.toThrow("changed outside this emitter");
  expect(await fs.readFile(raw, "utf8")).toBe("External change");
});

it("rejects a linked raw-output root before creating or writing through it", async () => {
  const f = await fixture();
  const external = path.join(f.root, "external-raw");
  await fs.mkdir(external);
  await fs.mkdir(f.output);
  await fs.symlink(
    external,
    path.join(f.output, "exercise-downloads"),
    process.platform === "win32" ? "junction" : "dir",
  );
  await expect(f.full()).rejects.toThrow("inside the output directory");
  expect(await fs.readdir(external)).toEqual([]);
});
