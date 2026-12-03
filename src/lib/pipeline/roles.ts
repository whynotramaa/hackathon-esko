import { config } from "../config";
import type { Artwork, Element, Rect } from "../types";
import { center } from "../artwork/geometry";

export function patternRole(text: string): string | null {
  const roles = config().vocabulary.roles;
  for (const r of roles) if (r.patterns.some((p) => new RegExp(p, "im").test(text))) return r.id;
  return null;
}

export function applyPatternRoles(elements: Element[]): Element[] {
  return elements.map((e) => {
    if (e.kind !== "text" || e.roleSource === "geometry") return e;
    const role = patternRole(e.text);
    return role ? { ...e, role, roleSource: "pattern" as const } : e;
  });
}

export function applyModelRoles(elements: Element[], labels: { id: string; role: string }[]): Element[] {
  const valid = new Set(config().vocabulary.roles.map((r) => r.id));
  const byId = new Map(labels.filter((l) => valid.has(l.role)).map((l) => [l.id, l.role]));
  return elements.map((e) => (e.roleSource === "none" && byId.has(e.id) ? { ...e, role: byId.get(e.id)!, roleSource: "model" as const } : e));
}

export const roleLabel = (id: string) => config().vocabulary.roles.find((r) => r.id === id)?.label ?? id;

export function panelOf(art: Artwork, el: Pick<Element, "panelId">) {
  return art.panels.find((p) => p.id === el.panelId) ?? null;
}

export function location(art: Artwork, el: Element, rect: Rect, line?: number) {
  const panel = panelOf(art, el);
  const { columns, rows } = config().app.regions;
  const base = panel?.bbox ?? [0, 0, art.width, art.height];
  const [cx, cy] = center(rect);
  const col = columns[Math.min(2, Math.max(0, Math.floor(((cx - base[0]) / (base[2] - base[0])) * 3)))];
  const row = rows[Math.min(2, Math.max(0, Math.floor(((cy - base[1]) / (base[3] - base[1])) * 3)))];
  const mm = (v: number) => Math.round(v * art.mmPerUnit);
  const pos = `${mm(rect[0] - base[0])} mm from left, ${mm(rect[1] - base[1])} mm from top, ${mm(rect[2] - rect[0])} × ${mm(rect[3] - rect[1])} mm`;
  const region = row === rows[1] && col === columns[1] ? `${row}` : `${row} ${col}`;
  const lineText = line && el.lines.length > 1 ? `, line ${line}` : "";
  return `${panel?.name ?? "Artwork"} panel › ${region} › block ${el.block}${lineText} (${pos}${art.physicalScaleKnown ? "" : ", approx."})`;
}

export function elementName(el: Element) {
  const first = (el.text.split("\n")[0] ?? "").trim();
  const label = roleLabel(el.role);
  if (el.kind === "graphic") return el.label ? `Graphic: ${el.label.replace(/\s*\(local image model[^)]*\)/, "")}` : "Graphic";
  if (el.kind === "barcode") return "Barcode";
  return el.role !== "other" ? label : first.length > 40 ? `${first.slice(0, 37)}…` : first || "Text";
}
