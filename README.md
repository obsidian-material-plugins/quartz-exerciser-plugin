# Exerciser for Quartz

A Quartz 5 transformer and emitter for read-only programming exercise projects created by the companion Obsidian Exerciser plugin. It renders fenced `exercise` blocks as responsive project viewers and emits one downloadable ZIP per exercise.

The source root is intentionally fixed at `content/assets/exercises/`. Root Index Panels is optional visual context, not a dependency.

## Install

```bash
npx quartz plugin add github:obsidian-material-plugins/quartz-exerciser-plugin
```

Keep the plugin before syntax highlighting so fenced blocks become viewers first:

```yaml
plugins:
  - source: github:obsidian-material-plugins/quartz-exerciser-plugin
    enabled: true
    options:
      exerciseRoot: assets/exercises
      defaultPreviewLimitBytes: 52428800
    order: 10
```

`exclude-from-quartz` must be known before Quartz performs its initial content glob. Add the plugin's pre-build helper to `quartz.ts`:

```ts
import { applyExerciseIgnorePatterns } from "./.quartz/plugins";
import { loadQuartzConfig, loadQuartzLayout } from "./quartz/plugins/loader/config-loader";

const config = await loadQuartzConfig();
await applyExerciseIgnorePatterns(config);

export default config;
export const layout = await loadQuartzLayout();
```

This excludes `.exercise.yml` and manifest policy paths before publication, rather than merely hiding them in the rendered viewer.

## Use

The Obsidian creation workflow generates the fence at the current cursor:

````markdown
```exercise
exercise: hello-world
entrypoint: src/Main.java
word-wrap: true
```
````

Choose files using the labelled selector. `entrypoint` is optional and `word-wrap` defaults to `true`.

Project-owned behavior lives in `content/assets/exercises/<name>/.exercise.yml`:

```yaml
version: 1
files:
  hide-from-preview:
    - instructor-notes/**
  exclude-from-quartz:
    - solutions/**
preview:
  ignore-size-limit: false
outputs:
  - source: src/Main.java
    heading: Expected output
    examples:
      - label: Example 1
        type: normal
        content: |-
          [stdout] Hello
highlights:
  - source: src/Main.java
    ranges:
      - lines: 3-8
        note: Main loop
        accent: "#7c3aed"
annotations:
  - source: src/Main.java
    line: 4
    text: Start here.
    inject-into-export: true
```

The sidecar is never rendered, published as an asset, or included in ZIP files. Preview-hidden files remain in downloads. Quartz-excluded files do not.

Individual downloads preserve authored filenames and source bytes, including
Markdown and names with spaces or capitals. They use Exerciser-owned routes rather
than rendered note routes. Explicit export annotations apply to both individual
downloads and ZIPs. Excluded files and the sidecar are never emitted there.

During watch builds, ZIPs refresh from current project files. Removing or renaming
a project removes only its unchanged ZIP from the same emitter/build context;
unrelated or externally changed output is preserved. Source inventory failures
stop cleanup rather than being treated as an empty project collection.

In the tested Quartz 5 host, edits to exercise assets can leave an already rendered
page preview cached even when its ZIP updates. Manifest publication policies are
also selected before the initial content scan. Use a clean build after source or
manifest changes to verify the published viewer and downloads; restart the watcher
after changing publication exclusions. Full watch parity remains under verification.

Expected-output references may use preview-hidden files, while excluded files are
never read or offered for download. References obey the effective preview size
limit unless the project explicitly bypasses it. Empty expected text stays empty;
missing, unreadable or oversized references show their authored fallback or an
unavailable explanation. Media files have previews/downloads and no text comparison.
Comparison uses the exact resolved text, including spaces and the final newline.

The fence, manifest, and preview-limit formats are versioned in the shared [plugin contract catalog](https://github.com/obsidian-material-plugins/plugin-contracts). Unsupported `.exercise.yml` versions fail the build so a newer contract is never interpreted as version 1.

## Viewer behavior

- Uses the locally selected `exercise-fence/v2` draft; publication is separate.
- Labelled file selection with responsive previews
- host syntax highlighting, raw view, line numbers, wrap toggle, and per-file download
- line-range focus, notes, accent colors, and annotations
- image, audio, video, and PDF previews
- terminal/stdout/stdin/stderr output markers, multiple examples, generated-file output, and accessible output comparison
- base-path-safe asset and ZIP URLs
- light, dark, narrow, and forced-colors styling
- English and Finnish viewer strings selected from the Quartz locale

The global settings note selected by `settings-note-convention/v1` may set `exercise-preview-size-limit` as positive bytes or a value such as `25 MB`. Only the configuration-directory `plugin-settings.json` record is read; an absent record uses root `index.md`. Invalid current records report selection unavailable. Old root records are inert. This setting is global-only; missing or malformed values use **50 MiB**. A manifest may bypass the limit for one exercise. The current reader declares `exercise-preview-limit/v3`; previously published versions remain historical.

For a custom Obsidian configuration directory, set `settingsNoteConventionPath`
in this plugin's Quartz options, for example `.vault-config/plugin-settings.json`.
The path must remain inside the content root, including after resolving links.
Exclude that configuration directory from publication. Canonical staging through
Root Books Workspace omits the selected directory and presents settings notes
as `index.md`, so the staged viewer needs no custom record path.

## Development

```bash
npm install
npm run check
npm run build
```

Tests, including pre-glob exclusion and ZIP integration tests, remain in this repository. The host site is a consumer, not a test dependency.

## License

MIT

The shared preview limit is global-only and overrides defaultPreviewLimitBytes when valid. With no valid shared value, Quartz uses its configured host fallback (50 MiB by default); a customized fallback can deliberately differ from Obsidian. hide-from-preview affects the viewer only, while exclude-from-quartz omits files from publication and exercise ZIPs. Neither policy should be inferred from navigation-only hiding.
