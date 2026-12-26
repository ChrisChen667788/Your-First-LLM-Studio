// A preset adapts to each screen. Manual dimensions belong to each panel, independent of its side.
export type SplitId = "chat" | "compare" | "retrieval" | "workflow" | "draft";
export type Slot = "panel" | "palette";
export type Preset = "editor" | "balanced" | "details";
export type Dock = {
  width: number | null;
  flip: boolean;
  preset?: "details";
  folded?: boolean;
  paletteWidth?: number;
  paletteFolded?: boolean;
};
export const defaultDock: Dock = { width: null, flip: false };

const layouts = {
  chat: { min: 246, max: 440, remaining: 506, breakpoint: 821, right: false },
  compare: { min: 296, max: 576, remaining: 412, breakpoint: 761, right: false },
  retrieval: { min: 322, max: 740, remaining: 466, breakpoint: 840, right: true },
  workflow: { min: 280, max: 532, remaining: 488, breakpoint: 840, right: true },
  draft: { min: 290, max: 506, remaining: 478, breakpoint: 1020, right: true },
};

// Storage is a whitelist. Never persist labels, text, targets, or temporary restrictions.
export function normalizeDock(saved: Dock, id?: SplitId): Dock {
  if (
    typeof saved?.flip !== "boolean" ||
    !(saved.width === null || (Number.isInteger(saved.width) && saved.width >= 200 && saved.width <= 800))
  )
    return defaultDock;
  const result: Dock = { width: saved.width, flip: saved.flip };
  if (saved.width === null && saved.preset === "details") result.preset = saved.preset;
  if (saved.folded === true && id !== "chat") result.folded = true;
  if (id === "draft") {
    if (saved.paletteFolded === true) result.paletteFolded = true;
    const width = saved.paletteWidth;
    if (typeof width === "number" && Number.isInteger(width) && width >= 148 && width <= 256)
      result.paletteWidth = width;
  }
  return result;
}

export function readDock(text: string | null, id?: SplitId): Dock {
  try {
    return normalizeDock(JSON.parse(text || "null"), id);
  } catch {
    return defaultDock;
  }
}

function bounds(min: number, ceiling: number) {
  const max = Math.max(min, Math.floor(ceiling));
  const limit = (width: number) => Math.max(min, Math.min(max, Math.round(width)));
  return { min, max, limit };
}

export function applyPreset(preset: Preset, dock: Dock, id: SplitId): Dock {
  if (preset === "editor") return { ...dock, folded: true, paletteFolded: id === "draft" };
  return { width: null, flip: dock.flip, preset: preset === "details" ? preset : undefined };
}

export function paneSize(id: SplitId, span: number, dock: Dock) {
  const { min, max: ceiling, remaining, breakpoint, right } = layouts[id];
  const draft = id === "draft";
  const panelRight = right !== dock.flip;
  const rail = dock.folded ? 40 : 24;
  const paletteRail = draft ? (dock.paletteFolded ? 40 : 24) : 0;
  const available = Math.floor(span) - remaining - rail - paletteRail;
  const paletteBounds = bounds(148, Math.min(256, available - (dock.folded ? 0 : min)));
  const paletteAuto = dock.preset === "details" ? span * 0.16 : 168;
  const paletteWidth = paletteBounds.limit(dock.paletteWidth ?? paletteAuto);
  const panel = bounds(min, Math.min(ceiling, available - (draft && !dock.paletteFolded ? paletteWidth : 0)));
  const auto = {
    chat: Math.min(span / 4, 310),
    compare: Math.max(308, (span - rail) * 0.358),
    retrieval: (span - rail) / 2.4,
    workflow: 300,
    draft: 300,
  }[id];
  const desired = dock.preset === "details" ? panel.max : auto;
  const width = panel.limit(dock.width ?? desired);
  const palette = bounds(148, Math.min(256, available - (dock.folded ? 0 : width)));
  return {
    ...panel,
    width,
    right: panelRight,
    rail,
    folded: !!dock.folded,
    enabled: span >= breakpoint,
    palette: {
      ...palette,
      width: palette.limit(paletteWidth),
      right: !panelRight,
      rail: paletteRail,
      folded: !!dock.paletteFolded,
    },
  };
}

export function resizeDock(dock: Dock, size: ReturnType<typeof paneSize>, slot: Slot, pixels: number): Dock {
  const next: Dock = { ...dock, preset: undefined };
  if (slot === "palette") {
    next.paletteWidth = size.palette.limit(pixels);
    if (dock.preset) next.width = size.width;
  } else {
    next.width = size.limit(pixels);
    if (dock.preset && size.palette.rail) next.paletteWidth = size.palette.width;
  }
  return next;
}
