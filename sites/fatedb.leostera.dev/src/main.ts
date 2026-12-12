import "./styles.css";
import { mountThreeBodyLooms } from "./loom";

// Copy buttons with ephemeral toast feedback (strict CSP safe — no inline styles).
for (const button of document.querySelectorAll<HTMLButtonElement>("[data-copy]")) {
  const toast = button.parentElement?.querySelector<HTMLElement>(".copy-toast");
  let timer: ReturnType<typeof setTimeout> | undefined;
  button.addEventListener("click", async () => {
    const text = button.dataset["copy"] ?? "";
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      const field = document.createElement("textarea");
      field.className = "sr-copy-field";
      field.value = text;
      document.body.append(field);
      field.select();
      copied = document.execCommand("copy");
      field.remove();
    }
    if (!toast) return;
    toast.textContent = copied ? (button.dataset["toast"] ?? "Copied") : "Couldn't copy";
    toast.hidden = false;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      toast.hidden = true;
    }, 2400);
  });
}

// Accessible nested-safe tablists with arrow-key navigation.
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
mountThreeBodyLooms(reducedMotion);
const recordingPlayers = new WeakMap<HTMLElement, () => void>();

for (const panel of document.querySelectorAll<HTMLElement>("[data-recording]")) {
  const lines = [...panel.querySelectorAll<HTMLElement>(".rec-line")];
  const replayBtn = panel.querySelector<HTMLButtonElement>("[data-replay]");
  let timers: ReturnType<typeof setTimeout>[] = [];

  const stopTimers = () => {
    for (const t of timers) clearTimeout(t);
    timers = [];
  };

  const play = () => {
    stopTimers();
    if (reducedMotion) {
      for (const line of lines) line.classList.remove("is-hidden");
      return;
    }
    for (const line of lines) line.classList.add("is-hidden");
    let elapsed = 100;
    for (const line of lines) {
      const delay = Number(line.dataset["delay"] ?? "220");
      elapsed += delay;
      timers.push(
        setTimeout(() => {
          line.classList.remove("is-hidden");
        }, elapsed),
      );
    }
  };

  recordingPlayers.set(panel, play);
  replayBtn?.addEventListener("click", play);
}

for (const root of document.querySelectorAll<HTMLElement>("[data-tablist]")) {
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')].filter(
    (tab) => tab.closest("[data-tablist]") === root,
  );
  const activate = (tab: HTMLButtonElement) => {
    for (const t of tabs) {
      const active = t === tab;
      t.setAttribute("aria-selected", String(active));
      t.tabIndex = active ? 0 : -1;
      const panelId = t.getAttribute("aria-controls");
      if (panelId) {
        const panel = document.getElementById(panelId);
        if (panel) {
          panel.hidden = !active;
          if (active) {
            const rec = panel.querySelector<HTMLElement>("[data-recording]");
            if (rec) recordingPlayers.get(rec)?.();
          }
        }
      }
    }
  };

  for (const tab of tabs) {
    tab.addEventListener("click", () => activate(tab));
    tab.addEventListener("keydown", (event) => {
      const deltas: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
      const step = deltas[event.key];
      if (step === undefined) return;
      event.preventDefault();
      const next = tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length];
      if (!next) return;
      activate(next);
      next.focus();
    });
  }
}

// Interactive Elastic Scale Simulator.
const scaleButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-scale-pick]")];
const scaleStages = [...document.querySelectorAll<HTMLElement>("[data-scale-stage]")];

function selectScaleStage(id: string): void {
  for (const btn of scaleButtons) {
    btn.setAttribute("aria-pressed", String(btn.dataset["scalePick"] === id));
  }
  for (const stage of scaleStages) {
    stage.hidden = stage.dataset["scaleStage"] !== id;
  }
}

for (const btn of scaleButtons) {
  const id = btn.dataset["scalePick"];
  if (!id) continue;
  btn.addEventListener("click", () => selectScaleStage(id));
}
