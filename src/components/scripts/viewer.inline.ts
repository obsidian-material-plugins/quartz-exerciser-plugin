// Dynamic HAST payloads are validated server-side before this browser-only script runs.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
import { appendDiff } from "./diff";

const make = (tag, className, content) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
};

const translations = {
  en: {
    compare: "Compare output",
    close: "Close",
    expected: "Expected",
    yours: "Your output",
    compareAction: "Compare",
    ready: "Paste output above, then choose Compare.",
    placeholder: "Paste your program output here…",
    help: "○ stdout — Ordinary output\n› stdin — User input\n! stderr — Error output",
    annotation: "Start here.",
    empty: "This example expects empty output.",
    fallback: "Authored fallback text.",
    mediaNoText: "This expected file has no text to compare.",
    download: "Download expected file",
  },
  fi: {
    compare: "Vertaa tulostetta",
    close: "Sulje",
    expected: "Odotettu",
    yours: "Oma tulosteesi",
    compareAction: "Vertaa",
    ready: "Liitä tuloste yllä olevaan kenttään ja valitse Vertaa.",
    placeholder: "Liitä ohjelman tuloste tähän…",
    help: "○ stdout — Normaali tuloste\n› stdin — Käyttäjän syöte\n! stderr — Virhetuloste",
    annotation: "Aloita tästä.",
    empty: "Tässä esimerkissä odotetaan tyhjää tulostetta.",
    fallback: "Tekijän määrittämä varateksti.",
    mediaNoText: "Tiedostossa ei ole vertailtavaa tekstiä.",
    download: "Lataa odotettu tiedosto",
  },
};

const addTerminal = (container, content, type) => {
  const pre = make("pre", `exercise-terminal exercise-terminal-${type}`);
  const lines = content.split("\n");
  for (const line of lines) {
    const marker = /^\[(stdout|stdin|stderr)\]\s?/.exec(line);
    const row = make(
      "span",
      `exercise-stream exercise-stream-${marker?.[1] || (type === "stderr" ? "stderr" : "stdout")}`,
    );
    const symbol =
      marker?.[1] === "stdin"
        ? "› stdin  "
        : marker?.[1] === "stderr" || type === "stderr"
          ? "! stderr "
          : "○ stdout ";
    row.textContent = `${symbol}${line.replace(/^\[(stdout|stdin|stderr)\]\s?/, "")}`;
    pre.append(row, document.createTextNode("\n"));
  }
  container.append(pre);
};

const createComparison = (payload, example, origin) => {
  if (example.state !== "text") return;
  const t = translations[payload.locale];
  const dialog = make("dialog", "exercise-comparison");
  const heading = make("header", "exercise-comparison-heading");
  heading.append(make("h3", "", t.compare));
  const close = make("button", "exercise-action", t.close);
  close.type = "button";
  close.addEventListener("click", () => dialog.close());
  heading.append(close);
  const inputs = make("div", "exercise-comparison-inputs");
  const expectedWrap = make("label", "exercise-comparison-field");
  expectedWrap.append(make("strong", "", t.expected));
  const expected = make("textarea");
  expected.readOnly = true;
  expected.value = example.resolvedContent;
  expectedWrap.append(expected);
  const actualWrap = make("label", "exercise-comparison-field");
  actualWrap.append(make("strong", "", t.yours));
  const actual = make("textarea");
  actual.placeholder = t.placeholder;
  actualWrap.append(actual);
  inputs.append(expectedWrap, actualWrap);
  const actions = make("div", "exercise-comparison-actions");
  const status = make("p", "exercise-muted", t.ready);
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const compare = make("button", "exercise-action", t.compareAction);
  compare.type = "button";
  const result = make("pre", "exercise-diff");
  compare.addEventListener("click", () => {
    appendDiff(result, expected.value, actual.value);
    status.textContent =
      expected.value === actual.value ? "No differences found" : "Differences found";
  });
  actions.append(status, compare);
  dialog.append(heading, inputs, actions, result);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  document.body.append(dialog);
  dialog.addEventListener(
    "close",
    () => {
      dialog.remove();
      if (origin.isConnected) origin.focus();
    },
    { once: true },
  );
  window.addCleanup(() => {
    dialog.close();
    dialog.remove();
  });
  dialog.showModal();
};

const renderNotes = (root, payload, selected) => {
  const target = root.querySelector(".exercise-source-notes");
  target.replaceChildren();
  const annotation = payload.annotations.find((item) => item.source === selected);
  if (annotation) {
    const row = make("p", "exercise-annotation", `ⓘ L${annotation.line} · ${annotation.text}`);
    target.append(row);
  }
  const highlight = payload.highlights.find((item) => item.source === selected);
  highlight?.ranges.forEach((range, index) => {
    if (!range.note) return;
    const row = make(
      "p",
      "exercise-highlight-note",
      `${String.fromCodePoint(0x2460 + index)} Lines ${range.lines} · ${range.note}`,
    );
    if (range.accent) row.style.setProperty("--exercise-accent", range.accent);
    target.append(row);
  });
  target.hidden = target.childElementCount === 0;
};

const applyLineStates = (root, payload, selected) => {
  const panel = [...root.querySelectorAll(".exercise-file-panel")].find(
    (item) => item.dataset.exerciseFile === selected,
  );
  if (!panel) return;
  const lines = panel.querySelectorAll(".exercise-source .line");
  lines.forEach((line, index) => {
    line.dataset.line = String(index + 1);
    line.classList.remove(
      "exercise-line-dim",
      "exercise-line-highlight",
      "exercise-line-annotated",
    );
  });
  const highlight = payload.highlights.find((item) => item.source === selected);
  if (highlight && lines.length) {
    lines.forEach((line) => line.classList.add("exercise-line-dim"));
    highlight.ranges.forEach((range) => {
      const [from, to = from] = range.lines.split("-").map(Number);
      for (let number = from; number <= to; number += 1) {
        const line = lines[number - 1];
        line?.classList.remove("exercise-line-dim");
        line?.classList.add("exercise-line-highlight");
        if (range.accent) line?.style.setProperty("--exercise-accent", range.accent);
      }
    });
  }
  payload.annotations
    .filter((item) => item.source === selected)
    .forEach((item) => lines[item.line - 1]?.classList.add("exercise-line-annotated"));
};

const renderOutput = (root, payload, selected) => {
  const target = root.querySelector(".exercise-output");
  target.replaceChildren();
  const association = payload.outputs.find((item) => item.source === selected);
  if (!association) {
    target.hidden = true;
    return;
  }
  target.hidden = false;
  let active = 0;
  const render = () => {
    const restoreFocus = target.contains(document.activeElement);
    let activeTab;
    target.replaceChildren();
    const heading = make("header", "exercise-output-heading");
    const example = association.examples[active];
    heading.append(make("strong", "", association.heading));
    const help = make("button", "exercise-help", "?");
    help.type = "button";
    help.title = translations[payload.locale].help;
    const compare = make("button", "exercise-action", translations[payload.locale].compare);
    compare.type = "button";
    compare.disabled = example.state !== "text";
    if (compare.disabled)
      compare.title =
        example.state === "unavailable" ? example.issue : translations[payload.locale].mediaNoText;
    compare.addEventListener("click", () => createComparison(payload, example, compare));
    heading.append(help, compare);
    target.append(heading);
    if (association.examples.length > 1) {
      const tabs = make("div", "exercise-output-tabs");
      association.examples.forEach((example, index) => {
        const tab = make("button", index === active ? "is-active" : "", example.label);
        tab.type = "button";
        tab.setAttribute("aria-pressed", String(index === active));
        if (index === active) activeTab = tab;
        tab.addEventListener("click", () => {
          active = index;
          render();
        });
        tabs.append(tab);
      });
      target.append(tabs);
    }
    target.append(make("code", "exercise-output-path", example.source));
    if (example.state === "media") {
      const kind = example.kind;
      const media = make("div", "exercise-media");
      let node;
      if (kind === "image") {
        node = document.createElement("img");
        node.alt = example.file;
      } else if (kind === "audio" || kind === "video") {
        node = document.createElement(kind);
        node.controls = true;
      } else if (kind === "pdf") {
        node = document.createElement("iframe");
        node.title = example.file;
      }
      if (node) {
        node.src = example.publicUrl;
        media.append(node);
        target.append(media);
      }
      const download = make("a", "exercise-action", translations[payload.locale].download);
      download.href = example.publicUrl;
      download.download = example.file.split("/").pop();
      download.dataset.routerIgnore = "";
      target.append(
        download,
        make("p", "exercise-muted", translations[payload.locale].mediaNoText),
      );
    } else if (example.state === "unavailable") {
      target.append(make("p", "exercise-muted", example.issue));
    } else {
      if (example.fallbackUsed)
        target.append(make("p", "exercise-muted", translations[payload.locale].fallback));
      if (example.resolvedContent === "")
        target.append(make("p", "exercise-muted", translations[payload.locale].empty));
      else
        addTerminal(
          target,
          example.resolvedContent,
          example.type === "file" || example.fallbackUsed ? "raw" : example.type,
        );
    }
    if (restoreFocus) activeTab?.focus({ preventScroll: true });
  };
  render();
};

const setupViewer = (root) => {
  if (root.dataset.exerciseReady === "true") return;
  root.dataset.exerciseReady = "true";
  let payload;
  try {
    payload = JSON.parse(decodeURIComponent(root.dataset.exercisePayload));
  } catch {
    return;
  }
  // Quartz rewrites SSR links through its note slugger. Keep the actual archive
  // route's case and punctuation, with the deployment prefix applied once.
  root.querySelector("[data-exercise-archive]").href = payload.zipUrl;
  let selected = payload.entrypoint;
  let raw = false;
  let wrap = payload.wordWrap;
  const selector = root.querySelector("[data-exercise-selector]");
  payload.files.forEach((file) => selector.append(new Option(file.path, file.path)));

  const select = (filePath) => {
    selected = filePath;
    update();
  };
  const update = () => {
    root.dataset.exerciseWrap = String(wrap);
    root.dataset.exerciseRaw = String(raw);
    root.querySelector(".exercise-current-path").textContent = selected;
    selector.value = selected;
    root.querySelectorAll(".exercise-file-panel").forEach((panel) => {
      const active = panel.dataset.exerciseFile === selected;
      panel.hidden = !active;
      panel.querySelector(".exercise-source")?.toggleAttribute("hidden", raw);
      panel.querySelector(".exercise-raw")?.toggleAttribute("hidden", !raw);
    });
    renderNotes(root, payload, selected);
    applyLineStates(root, payload, selected);
    renderOutput(root, payload, selected);
  };
  selector.addEventListener("change", () => select(selector.value));
  root.querySelector('[data-exercise-action="copy"]').addEventListener("click", async () => {
    const file = payload.files.find((item) => item.path === selected);
    if (file?.content !== undefined) await navigator.clipboard.writeText(file.content);
  });
  root.querySelector('[data-exercise-action="download"]').addEventListener("click", () => {
    const file = payload.files.find((item) => item.path === selected);
    if (!file?.publicUrl) return;
    const link = document.createElement("a");
    link.href = file.publicUrl;
    link.download = file.basename;
    link.click();
  });
  root.querySelector('[data-exercise-action="wrap"]').addEventListener("click", () => {
    wrap = !wrap;
    update();
  });
  root.querySelector('[data-exercise-action="raw"]').addEventListener("click", () => {
    raw = !raw;
    update();
  });
  update();
};

const initialize = () => document.querySelectorAll(".exercise-viewer").forEach(setupViewer);
document.addEventListener("nav", initialize);
// This resource persists across SPA navigation and can run before Quartz's
// cleanup API is installed. Keep its initializer for the document lifetime;
// dialogs register their own cleanup only when opened after initialization.
initialize();

export default "";
