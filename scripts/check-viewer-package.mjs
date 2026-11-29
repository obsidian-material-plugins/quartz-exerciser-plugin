import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { transformer, parseExerciseFence } from "../dist/index.js";

// Exercise the release bundle's actual Quartz transformer and emitted resources.
const directory = await fs.mkdtemp(path.join(os.tmpdir(), "exercise-viewer-package-"));
try {
  const project = path.join(directory, "assets/exercises/example");
  await fs.mkdir(project, { recursive: true });
  await fs.mkdir(path.join(project, "expected"));
  await fs.writeFile(path.join(project, "expected/empty.txt"), "");
  await fs.writeFile(path.join(project, "secret.txt"), "MUST NOT APPEAR");
  await fs.writeFile(
    path.join(project, ".exercise.yml"),
    JSON.stringify({
      version: 1,
      files: { "hide-from-preview": ["expected/**"], "exclude-from-quartz": ["secret.txt"] },
      outputs: [
        {
          source: "main.py",
          examples: [
            {
              type: "normal",
              "content-file": "expected/empty.txt",
              fallback: "must not replace empty",
            },
            { type: "normal", "content-file": "missing.txt" },
            { type: "file", file: "secret.txt", fallback: "must not bypass exclusion" },
          ],
        },
      ],
    }),
  );
  await fs.writeFile(path.join(project, "main.py"), 'print("hello")\n');
  await fs.writeFile(path.join(project, "README.md"), "# Unchanged project source\n");
  const ctx = {
    argv: { directory },
    cfg: { configuration: { locale: "en", baseUrl: "example.test/notes" } },
  };
  const plugin = transformer();
  const source = "exercise: example\nentrypoint: README.md\nword-wrap: false";
  assert.deepEqual(parseExerciseFence(source), {
    exercise: "example",
    entrypoint: "README.md",
    "word-wrap": false,
  });
  const tree = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "pre",
        properties: {},
        children: [
          {
            type: "element",
            tagName: "code",
            properties: { className: ["language-exercise"] },
            children: [{ type: "text", value: source }],
          },
        ],
      },
    ],
  };
  const render = plugin.htmlPlugins(ctx)[0]();
  await render(tree);
  const nodes = [];
  const walk = (node) => {
    nodes.push(node);
    for (const child of node.children ?? []) walk(child);
  };
  walk(tree);
  const viewer = tree.children[0];
  const payload = JSON.parse(decodeURIComponent(viewer.properties.dataExercisePayload));
  assert.equal(payload.entrypoint, "README.md");
  assert.equal(payload.zipUrl, "/notes/exercises/example.zip");
  assert.equal(
    nodes.find((node) => node.tagName === "a" && node.properties?.download === "example.zip")
      .properties.href,
    "/exercises/example.zip",
    "Quartz must resolve the content-root ZIP path without duplicating the deployment prefix",
  );
  assert.deepEqual(payload.files.map((file) => file.path).sort(), ["README.md", "main.py"]);
  assert.ok(
    payload.files.every((file) =>
      /^\/notes\/exercise-downloads\/[a-f0-9]{64}\/[a-f0-9]{64}\.(txt|py)$/.test(file.publicUrl),
    ),
  );
  assert.equal(nodes.filter((node) => node.properties?.dataExerciseArchive === true).length, 1);
  assert.ok(
    nodes
      .filter((node) => node.tagName === "a" && node.properties?.download)
      .every((node) => node.properties.dataRouterIgnore === true),
  );
  assert.deepEqual(
    payload.outputs[0].examples.map((example) => example.state),
    ["text", "unavailable", "unavailable"],
  );
  assert.equal(payload.outputs[0].examples[0].resolvedContent, "");
  assert.equal(payload.outputs[0].examples[0].fallbackUsed, false);
  assert.ok(!JSON.stringify(payload).includes("MUST NOT APPEAR"));
  assert.ok(!("publicUrl" in payload.outputs[0].examples[2]));
  assert.equal(nodes.filter((node) => node.tagName === "select").length, 1);
  assert.equal(
    nodes.filter((node) => node.tagName === "aside" || node.properties?.role === "tablist").length,
    0,
  );
  const selectedPanel = nodes.find((node) => node.properties?.dataExerciseFile === "README.md");
  assert.equal(selectedPanel.properties.hidden, false);
  const resources = plugin.externalResources();
  let initializations = 0;
  const navigation = [];
  vm.runInNewContext(resources.js[0].script, {
    document: {
      addEventListener(name, callback) {
        if (name === "nav") navigation.push(callback);
      },
      querySelectorAll() {
        initializations++;
        return [];
      },
    },
    window: {}, // Quartz installs its cleanup API after persistent resources load.
  });
  assert.equal(navigation.length, 1);
  assert.equal(initializations, 1);
  navigation[0]();
  navigation[0]();
  assert.equal(initializations, 3, "The persistent initializer must handle later navigation");
  const css = resources.css[0].content;
  assert.ok(/\.exercise-selector\s*\{\s*display:\s*block/.test(css));
  assert.ok(!/exercise-(?:tree|source-tabs|layout)/.test(css + resources.js[0].script));
  assert.equal(
    await fs.readFile(path.join(project, "README.md"), "utf8"),
    "# Unchanged project source\n",
  );
  console.log(
    "Release-bundle Quartz rendering, selector, initial file, resources and source preservation pass.",
  );
} finally {
  const resolved = await fs.realpath(directory);
  const temporaryRoot = await fs.realpath(os.tmpdir());
  assert.equal(path.dirname(resolved), temporaryRoot);
  assert.ok(path.basename(resolved).startsWith("exercise-viewer-package-"));
  await fs.rm(resolved, { recursive: true });
}
