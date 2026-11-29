# Changelog

## 0.4.0

### Minor Changes

- Use one labeled file selector and apply the exercise's current inclusion rules
  to the viewer, published files and downloads.

- Emit owned raw-file downloads so authored filename case, punctuation and Markdown
  survive host route rewriting. Keep source/export bytes, inclusion policy and
  annotation behavior aligned with ZIP exports; retire only owned unchanged files.
- Restore archive links from their validated payload after host link rewriting.
  Keep download links out of SPA navigation so clicking them saves the file.

- Keep generated ZIP links relative to Quartz's content namespace so nested
  deployments do not repeat their base path. Retain keyboard focus/pressed state
  when choosing output examples and announce comparison results.
- Initialize persistent viewer resources before and across Quartz navigation
  without calling the host cleanup API before it is installed.

- Remove owned exercise ZIPs after project deletion or rename during watch
  builds. Preserve unrelated/changed output, reject linked path escapes and
  report inventory errors before cleanup.

- Preserve empty expected text and distinguish unavailable/media results. Enforce
  reference exclusion, safe paths and size limits before reads or public links;
  retain hidden references and authored fallbacks without bypassing exclusions.

- Select exercise files with one labelled selector and declare exercise-fence/v2.
- Read current neutral settings-note records,
  support a content-relative `settingsNoteConventionPath`, reject external
  record links, and retain standalone global-only preview limits without writes.

- Use the lockfile and npm download cache in CI for reproducible dependency setup.

## 0.3.0

### Minor Changes

- Declare the shared Exerciser v1 contracts and fail builds for missing or unsupported manifest versions.

## 0.2.2

### Patch Changes

- 6f6ff32: Allow underscore-prefixed exercise directories while preserving single-directory path validation.

## 0.2.1

### Patch Changes

- d5398b3: Keep the package, Quartz manifest, and lockfile versions aligned during automated releases and normalize the npm repository metadata.

## 0.2.0

### Minor Changes

- c913804: Add the initial exercise viewer, archive emitter, and pre-build publication policy.

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

- Read only the current configuration-directory filename record. Keep standalone index defaults, reject invalid current records, and leave old root files untouched. Declare exercise-preview-limit/v3 for current filename discovery.

### Added

- Responsive exercise project viewers for fenced `exercise` blocks.
- Manifest-controlled preview, publication, output, highlight, and annotation behavior.
- Per-exercise ZIP emission and pre-build ignore-pattern integration.
