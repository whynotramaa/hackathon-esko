import * as mupdf from "mupdf";
import { createHash } from "node:crypto";
import { config } from "../config";
import type { Artwork, Element, Line, Panel, Rect } from "../types";
import { area, center, contains, gap, overlapArea, roundRect, union, unionAll } from "./geometry";
import { ocrPng } from "./ocr";

type Seg = { x0: number; y0: number; x1: number; y1: number; dieline: boolean };
type Fill = { bbox: Rect; isRect: boolean; dieline: boolean; color: number[] };

const PT_MM = 25.4 / 72;

function mimeFor(name: string, mime: string) {
  if (mime && mime !== "application/octet-stream") return mime;
  const ext = name.toLowerCase().split(".").pop();
  return ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "tif" || ext === "tiff" ? "image/tiff" : mime;
}

function matcher(names: string[]) {
  const ls = names.map((n) => n.toLowerCase());
  return (s: string) => {
    const l = s.toLowerCase();
    return ls.some((n) => new RegExp(`(^|[^a-z])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(l));
  };
}

type GuideText = { text: string; at: [number, number] };
type Glyph = { c: string; o: [number, number]; dir: [number, number]; up: [number, number]; adv: number; size: number; font: string };

export function captureVectors(page: mupdf.Page) {
  const cfg = config().app.panels;
  const isDie = matcher(cfg.dielineNames);
  const isGuide = matcher(cfg.nonPrintingLayers);
  const layers: string[] = [];
  const segs: Seg[] = [];
  const fills: Fill[] = [];
  const images: Rect[] = [];
  const guides: GuideText[] = [];
  const textObjs: Glyph[][] = [];
  const inGuide = () => layers.some(isGuide);
  const tx = (m: mupdf.Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const walk = (path: mupdf.Path, ctm: mupdf.Matrix) => {
    const pts: [number, number][] = [];
    const lines: [number, number, number, number][] = [];
    let cur: [number, number] = [0, 0];
    let start: [number, number] = [0, 0];
    let curves = 0;
    path.walk({
      moveTo(x, y) {
        cur = start = tx(ctm, x, y);
        pts.push(cur);
      },
      lineTo(x, y) {
        const p = tx(ctm, x, y);
        lines.push([cur[0], cur[1], p[0], p[1]]);
        cur = p;
        pts.push(p);
      },
      curveTo(x1, y1, x2, y2, x3, y3) {
        curves++;
        const c1 = tx(ctm, x1, y1), c2 = tx(ctm, x2, y2), e = tx(ctm, x3, y3);
        let prev = cur;
        for (let i = 1; i <= 8; i++) {
          const t = i / 8, u = 1 - t;
          const q: [number, number] = [u * u * u * cur[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * e[0], u * u * u * cur[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * e[1]];
          lines.push([prev[0], prev[1], q[0], q[1]]);
          prev = q;
        }
        pts.push(c1, c2, e);
        cur = e;
      },
      closePath() {
        if (cur[0] !== start[0] || cur[1] !== start[1]) lines.push([cur[0], cur[1], start[0], start[1]]);
        cur = start;
      },
    });
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const bbox: Rect = pts.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : [0, 0, 0, 0];
    const axis = lines.every(([a, b, c, d]) => Math.abs(a - c) < 0.01 || Math.abs(b - d) < 0.01);
    return { bbox, lines, isRect: curves === 0 && lines.length === 4 && axis };
  };
  const device = new mupdf.Device({
    beginLayer(name) {
      layers.push(name);
    },
    endLayer() {
      layers.pop();
    },
    strokePath(path, _stroke, ctm, cs) {
      const dieline = layers.some(isDie) || isDie(cs.getName());
      if (!dieline && inGuide()) return;
      for (const [x0, y0, x1, y1] of walk(path, ctm).lines) segs.push({ x0, y0, x1, y1, dieline });
    },
    fillPath(path, _eo, ctm, cs, color) {
      if (inGuide()) return;
      const w = walk(path, ctm);
      fills.push({ bbox: w.bbox, isRect: w.isRect, dieline: layers.some(isDie) || isDie(cs.getName()), color });
    },
    fillText(text, ctm) {
      if (!inGuide()) {
        textObjs.push(glyphsOf(text, ctm));
        return;
      }
      let str = "";
      const pts: [number, number][] = [];
      text.walk({
        showGlyph(_f, trm, _g, uni) {
          str += String.fromCodePoint(uni);
          pts.push(tx(ctm, trm[4], trm[5]));
        },
      });
      if (str.trim() && pts.length) guides.push({ text: str.trim(), at: [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length] });
    },
    strokeText(text, _st, ctm) {
      if (!inGuide()) textObjs.push(glyphsOf(text, ctm));
    },
    fillImage(_img, ctm) {
      if (inGuide()) return;
      const c = [tx(ctm, 0, 0), tx(ctm, 1, 0), tx(ctm, 0, 1), tx(ctm, 1, 1)];
      images.push([Math.min(...c.map((p) => p[0])), Math.min(...c.map((p) => p[1])), Math.max(...c.map((p) => p[0])), Math.max(...c.map((p) => p[1]))]);
    },
  });
  page.run(device, mupdf.Matrix.identity);
  device.close();
  return { segs, fills, images, guides, textObjs };

  function glyphsOf(text: mupdf.Text, ctm: mupdf.Matrix) {
    const out: Glyph[] = [];
    const lin = (x: number, y: number): [number, number] => [ctm[0] * x + ctm[2] * y, ctm[1] * x + ctm[3] * y];
    text.walk({
      showGlyph(font, trm, gid, uni) {
        if (uni < 0) return;
        const up = lin(trm[2], trm[3]);
        const size = Math.hypot(up[0], up[1]);
        if (size <= 0) return;
        const d = lin(trm[0], trm[1]);
        out.push({ c: String.fromCodePoint(uni), o: tx(ctm, trm[4], trm[5]), dir: d, up, adv: font.advanceGlyph(gid), size, font: font.getName() });
      },
    });
    return out;
  }
}

function glyphBox(g: Glyph): Rect {
  const pts: [number, number][] = [];
  for (const a of [0, g.adv]) for (const h of [-0.22, 0.78]) pts.push([g.o[0] + g.dir[0] * a + g.up[0] * h, g.o[1] + g.dir[1] * a + g.up[1] * h]);
  return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
}

function objectLines(objs: Glyph[][]): Line[] {
  const lines: Line[] = [];
  for (const obj of objs) {
    let cur: Glyph[] = [];
    const flush = () => {
      if (cur.some((g) => g.c.trim())) {
        const chars = cur.map((g) => ({ c: g.c, b: glyphBox(g) }));
        const size = Math.max(...cur.map((g) => g.size));
        const font = cur.find((g) => g.size === size)!.font;
        lines.push({ text: chars.map((c) => c.c).join(""), bbox: unionAll(chars.filter((c) => c.c.trim()).map((c) => c.b)), size, font, chars });
      }
      cur = [];
    };
    for (const g of obj) {
      const prev = cur[cur.length - 1];
      if (prev) {
        const end: [number, number] = [prev.o[0] + prev.dir[0] * prev.adv, prev.o[1] + prev.dir[1] * prev.adv];
        const dist = Math.hypot(g.o[0] - end[0], g.o[1] - end[1]);
        const upn: [number, number] = [prev.up[0] / prev.size, prev.up[1] / prev.size];
        const off = Math.abs((g.o[0] - prev.o[0]) * upn[0] + (g.o[1] - prev.o[1]) * upn[1]);
        const sameDir = Math.abs(g.dir[0] * prev.dir[1] - g.dir[1] * prev.dir[0]) < 0.05 * g.size * prev.size;
        if (dist > Math.max(g.size, prev.size) * 3 || (sameDir && off > prev.size * 0.5)) flush();
      }
      cur.push(g);
    }
    flush();
  }
  return lines;
}

function hideGuideLayers(doc: mupdf.Document) {
  if (!(doc instanceof mupdf.PDFDocument)) return;
  const isGuide = matcher(config().app.panels.nonPrintingLayers);
  for (let i = 0; i < doc.countLayers(); i++) if (isGuide(doc.getLayerName(i))) doc.setLayerVisible(i, false);
}

function vectorLines(page: mupdf.Page, objs: Glyph[][]): Line[] {
  const fromObjects = objectLines(objs);
  if (fromObjects.length) return splitWideGaps(joinFragments(tidy(dedupe(fromObjects))), 12);
  const st = page.toStructuredText("preserve-whitespace");
  const lines: Line[] = [];
  let cur: Line | null = null;
  st.walk({
    beginLine(bbox) {
      cur = { text: "", bbox: bbox as Rect, size: 0, font: "", chars: [] };
    },
    onChar(c, _origin, font, size, quad) {
      if (!cur) return;
      const xs = [quad[0], quad[2], quad[4], quad[6]], ys = [quad[1], quad[3], quad[5], quad[7]];
      cur.chars.push({ c, b: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
      cur.text += c;
      if (size > cur.size) {
        cur.size = size;
        cur.font = font.getName();
      }
    },
    endLine() {
      if (cur && cur.text.trim()) {
        cur.text = cur.text.replace(/\s+$/, "");
        cur.chars = cur.chars.slice(0, cur.text.length);
        cur.bbox = unionAll(cur.chars.filter((ch) => ch.c.trim()).map((ch) => ch.b));
        lines.push(cur);
      }
      cur = null;
    },
  });
  return splitWideGaps(respace(dedupe(lines)), 1.5);
}

function dedupe(lines: Line[]): Line[] {
  const seen = new Set<string>();
  const out: Line[] = [];
  for (const l of lines) {
    const chars = l.chars.filter((ch) => {
      if (!ch.c.trim()) return true;
      const k = `${ch.c}|${Math.round(ch.b[0])}|${Math.round(ch.b[1])}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (!chars.some((c) => c.c.trim())) continue;
    out.push({ ...l, chars, text: chars.map((c) => c.c).join("") });
  }
  return out;
}

function tidy(lines: Line[]): Line[] {
  return lines
    .map((l) => {
      const chars = l.chars.filter((c, i, a) => c.c.trim() || (i > 0 && a[i - 1].c.trim() && i < a.length - 1));
      return { ...l, chars, text: chars.map((c) => c.c).join("") };
    })
    .filter((l) => l.text.trim());
}

function joinFragments(lines: Line[]): Line[] {
  const flat = (l: Line) => l.bbox[2] - l.bbox[0] >= (l.bbox[3] - l.bbox[1]) * 0.5 || l.text.length === 1;
  const sorted = [...lines].sort((a, b) => a.bbox[0] - b.bbox[0]);
  const out: Line[] = [];
  for (const l of sorted) {
    const host = flat(l)
      ? out.find((h) => {
          if (!flat(h)) return false;
          const ratio = Math.max(h.size, l.size) / Math.min(h.size, l.size);
          const dx = l.bbox[0] - h.bbox[2];
          return ratio < 1.15 && Math.abs(h.bbox[3] - l.bbox[3]) < h.size * 0.3 && dx > -h.size * 0.2 && dx < h.size * 0.6;
        })
      : undefined;
    if (!host) {
      out.push({ ...l, chars: [...l.chars] });
      continue;
    }
    const dx = l.bbox[0] - host.bbox[2];
    if (dx > host.size * 0.15 && !host.text.endsWith(" ")) host.chars.push({ c: " ", b: [host.bbox[2], host.bbox[1], l.bbox[0], host.bbox[3]] });
    host.chars.push(...l.chars);
    host.text = host.chars.map((c) => c.c).join("");
    host.bbox = union(host.bbox, l.bbox);
  }
  return out;
}

function respace(lines: Line[]): Line[] {
  return lines.map((l) => {
    const glyphs = l.chars.filter((c) => c.c.trim());
    if (glyphs.length < 3) return { ...l, chars: glyphs, text: glyphs.map((g) => g.c).join("") };
    const vertical = (l.bbox[3] - l.bbox[1]) > (l.bbox[2] - l.bbox[0]) * 1.5;
    const gaps = glyphs.slice(1).map((g, i) => (vertical ? g.b[1] - glyphs[i].b[3] : g.b[0] - glyphs[i].b[2]));
    const sorted = [...gaps].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const threshold = Math.max(median, 0) + l.size * 0.18;
    const chars: Line["chars"] = [glyphs[0]];
    for (let i = 1; i < glyphs.length; i++) {
      if (gaps[i - 1] > threshold) {
        const a = glyphs[i - 1].b, b = glyphs[i].b;
        chars.push({ c: " ", b: vertical ? [a[0], a[3], a[2], b[1]] : [a[2], a[1], b[0], a[3]] });
      }
      chars.push(glyphs[i]);
    }
    return { ...l, chars, text: chars.map((c) => c.c).join("") };
  });
}

function splitWideGaps(lines: Line[], factor: number): Line[] {
  const out: Line[] = [];
  for (const l of lines) {
    let start = 0;
    for (let i = 1; i < l.chars.length; i++) {
      const prev = l.chars[i - 1], ch = l.chars[i];
      if (ch.b[0] - prev.b[2] > l.size * factor) {
        out.push(sub(l, start, i));
        start = i;
      }
    }
    out.push(sub(l, start, l.chars.length));
  }
  return out.filter((l) => l.text.trim());
  function sub(l: Line, a: number, b: number): Line {
    const chars = l.chars.slice(a, b);
    const text = chars.map((c) => c.c).join("");
    const lead = text.length - text.trimStart().length;
    const trimmed = chars.slice(lead, lead + text.trim().length);
    return { ...l, text: text.trim(), chars: trimmed, bbox: unionAll(trimmed.map((c) => c.b)) };
  }
}

async function ocrLines(page: mupdf.Page): Promise<{ lines: Line[]; confidence: Map<Line, number> }> {
  const { ocrDpi } = config().app.render;
  const scale = ocrDpi / 72;
  const pix = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false, true);
  const png = pix.asPNG();
  const result = await ocrPng(png);
  const lines: Line[] = [];
  const confidence = new Map<Line, number>();
  for (const item of result) {
    if (item.confidence < config().app.ocr.minConfidence || !item.text.trim()) continue;
    const b: Rect = [item.box.x / scale, item.box.y / scale, (item.box.x + item.box.width) / scale, (item.box.y + item.box.height) / scale];
    const text = item.text.trim();
    const w = (b[2] - b[0]) / Math.max(1, text.length);
    const chars = [...text].map((c, i) => ({ c, b: [b[0] + i * w, b[1], b[0] + (i + 1) * w, b[3]] as Rect }));
    const line: Line = { text, bbox: b, size: (b[3] - b[1]) / 1.15, font: "OCR", chars };
    lines.push(line);
    confidence.set(line, item.confidence);
  }
  return { lines, confidence };
}

function detectPanels(segs: Seg[], pageRect: Rect, mmPerUnit: number): Panel[] {
  const cfg = config().app.panels;
  const die = segs.filter((s) => s.dieline);
  if (die.length < 4) return [{ id: "p1", name: cfg.names[0], bbox: pageRect, source: "page" }];
  const step = cfg.gridMm / mmPerUnit;
  const W = Math.ceil(pageRect[2] / step) + 2, H = Math.ceil(pageRect[3] / step) + 2;
  const grid = new Uint8Array(W * H);
  const mark = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const gx = Math.floor(x / step) + 1 + dx, gy = Math.floor(y / step) + 1 + dy;
        if (gx >= 0 && gy >= 0 && gx < W && gy < H) grid[gy * W + gx] = 1;
      }
  };
  for (const s of die) {
    const n = Math.max(1, Math.ceil(Math.hypot(s.x1 - s.x0, s.y1 - s.y0) / (step / 2)));
    for (let i = 0; i <= n; i++) mark(s.x0 + ((s.x1 - s.x0) * i) / n, s.y0 + ((s.y1 - s.y0) * i) / n);
  }
  const label = new Int32Array(W * H);
  const regions: { id: number; minX: number; minY: number; maxX: number; maxY: number; cells: number; edge: boolean }[] = [];
  const stack: number[] = [];
  for (let start = 0; start < W * H; start++) {
    if (grid[start] || label[start]) continue;
    const r = { id: regions.length + 1, minX: W, minY: H, maxX: 0, maxY: 0, cells: 0, edge: false };
    regions.push(r);
    label[start] = r.id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % W, y = (i - x) / W;
      r.cells++;
      if (x < r.minX) r.minX = x;
      if (y < r.minY) r.minY = y;
      if (x > r.maxX) r.maxX = x;
      if (y > r.maxY) r.maxY = y;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) r.edge = true;
      for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < W * H && !grid[j] && !label[j]) {
        label[j] = r.id;
        stack.push(j);
      }
    }
  }
  const minCells = cfg.minPanelAreaMm2 / (cfg.gridMm * cfg.gridMm);
  const minSide = cfg.minPanelWidthMm / cfg.gridMm;
  const cells = regions
    .filter((r) => !r.edge && (r.maxX - r.minX + 2) * (r.maxY - r.minY + 2) >= minCells && r.maxX - r.minX + 2 >= minSide && r.maxY - r.minY + 2 >= minSide)
    .map((r) => [(r.minX - 1) * step, (r.minY - 1) * step, (r.maxX + 1) * step, (r.maxY + 1) * step] as Rect)
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  if (!cells.length) return [{ id: "p1", name: cfg.names[0], bbox: pageRect, source: "page" }];
  return cells.map((bbox, i) => ({ id: `p${i + 1}`, name: `Panel ${i + 1}`, bbox: roundRect(bbox), source: "dieline" as const }));
}

function nameFromGuides(panels: Panel[], guides: GuideText[]) {
  const aliases = Object.entries(config().app.panels.labelAliases);
  const hits = new Map<string, Panel[]>();
  for (const g of guides) {
    const t = g.text.toLowerCase().replace(/\s+/g, " ");
    const hit = aliases.find(([, al]) => al.some((a) => t.includes(a.toLowerCase())));
    const panel = hit && panels.find((p) => contains(p.bbox, g.at));
    if (!hit || !panel) continue;
    const list = hits.get(hit[0]) ?? [];
    if (!list.includes(panel)) list.push(panel);
    hits.set(hit[0], list);
  }
  const named = new Map<string, string>();
  const frontName = config().app.panels.names[0];
  const fronts = hits.get(frontName) ?? [];
  const front = [...fronts].sort((x, y) => area(y.bbox) - area(x.bbox))[0];
  if (front) named.set(front.id, frontName);
  for (const [name, list] of hits) {
    if (name === frontName) continue;
    const free = list.filter((p) => !named.has(p.id));
    const pick = front ? free.sort((x, y) => gap(x.bbox, front.bbox) - gap(y.bbox, front.bbox) || area(y.bbox) - area(x.bbox))[0] : free.sort((x, y) => area(y.bbox) - area(x.bbox))[0];
    if (pick) named.set(pick.id, name);
  }
  return named;
}

function nameFor(names: string[], i: number) {
  return names[i] ?? `Panel ${i + 1}`;
}

export function guessPanelNames(panels: Panel[], elements: Element[], mmPerUnit: number, preset = new Map<string, string>()) {
  if (panels.length <= 1) return panels;
  const cfg = config().app.panels;
  const names = cfg.names;
  const textOf = (p: Panel) => elements.filter((e) => e.panelId === p.id && e.kind === "text");
  const maxSize = (p: Panel) => Math.max(0, ...textOf(p).flatMap((e) => e.lines.map((l) => l.size)));
  const chars = (p: Panel) => textOf(p).reduce((s, e) => s + e.text.length, 0);
  const width = (p: Panel) => p.bbox[2] - p.bbox[0];
  const height = (p: Panel) => p.bbox[3] - p.bbox[1];
  const assigned = new Map<string, string>(preset);
  const free = () => panels.filter((p) => !assigned.has(p.id));
  const taken = (n: string) => [...assigned.values()].includes(n);
  const narrow = (p: Panel) => width(p) * mmPerUnit <= cfg.glueFlapMaxWidthMm || height(p) * mmPerUnit <= cfg.glueFlapMaxWidthMm;
  const presetFront = panels.find((p) => assigned.get(p.id) === nameFor(names, 0));
  const front = presetFront ?? [...free()].filter((p) => !narrow(p)).sort((a, b) => maxSize(b) - maxSize(a) || area(b.bbox) - area(a.bbox))[0];
  if (front && !presetFront) assigned.set(front.id, nameFor(names, 0));
  if (!taken(nameFor(names, 6))) {
    const inRow = (p: Panel) => (front ? Math.min(p.bbox[3], front.bbox[3]) - Math.max(p.bbox[1], front.bbox[1]) : 0) / Math.max(1, height(p));
    const glue = free().filter(narrow).sort((a, b) => inRow(b) - inRow(a) || area(b.bbox) - area(a.bbox))[0];
    if (glue) assigned.set(glue.id, nameFor(names, 6));
  }
  const big = taken(nameFor(names, 1)) ? [] : free().filter((p) => front && width(p) >= width(front) * cfg.narrowPanelRatio && height(p) >= height(front) * cfg.narrowPanelRatio);
  const back = big.sort((a, b) => chars(b) - chars(a))[0];
  if (back) assigned.set(back.id, nameFor(names, 1));
  if (front) {
    const xOverlap = (p: Panel) => Math.min(p.bbox[2], front.bbox[2]) - Math.max(p.bbox[0], front.bbox[0]);
    const column = free().filter((p) => xOverlap(p) >= Math.min(width(p), width(front)) * 0.5);
    for (const [idx, above] of [[4, true], [5, false]] as const) {
      if (taken(nameFor(names, idx))) continue;
      const pick = column.filter((p) => !assigned.has(p.id) && (above ? center(p.bbox)[1] < front.bbox[1] : center(p.bbox)[1] > front.bbox[3])).sort((a, b) => gap(a.bbox, front.bbox) - gap(b.bbox, front.bbox))[0];
      if (pick) assigned.set(pick.id, nameFor(names, idx));
    }
    for (const p of free()) {
      const c = center(p.bbox), f = center(front.bbox);
      const sameRow = c[1] > front.bbox[1] && c[1] < front.bbox[3];
      if (!sameRow) continue;
      const idx = c[0] < f[0] ? 2 : 3;
      if ([...assigned.values()].includes(nameFor(names, idx))) continue;
      assigned.set(p.id, nameFor(names, idx));
    }
  }
  const namedPanels = panels.filter((p) => assigned.has(p.id));
  const used = new Set(assigned.values());
  return panels.map((p) => {
    const fixed = assigned.get(p.id);
    if (fixed) return { ...p, name: fixed };
    const c = center(p.bbox);
    const shared = (a: Panel) => Math.max(Math.min(a.bbox[2], p.bbox[2]) - Math.max(a.bbox[0], p.bbox[0]), Math.min(a.bbox[3], p.bbox[3]) - Math.max(a.bbox[1], p.bbox[1]));
    const bucket = (a: Panel) => Math.round((gap(a.bbox, p.bbox) * mmPerUnit) / 2);
    const anchors = namedPanels.filter((a) => assigned.get(a.id) !== nameFor(names, 6));
    const near = [...(anchors.length ? anchors : namedPanels)].sort((a, b) => bucket(a) - bucket(b) || shared(b) - shared(a))[0];
    let name = `Panel ${p.id.slice(1)}`;
    if (near) {
      const nc = center(near.bbox);
      const dx = c[0] - nc[0], dy = c[1] - nc[1];
      const rel = Math.abs(dy) > Math.abs(dx) ? (dy < 0 ? "above" : "below") : dx < 0 ? "left of" : "right of";
      name = `Flap ${rel} ${assigned.get(near.id) ?? near.name}`;
    }
    let unique = name, k = 2;
    while (used.has(unique)) unique = `${name} (${k++})`;
    used.add(unique);
    return { ...p, name: unique };
  });
}

function groupBlocks(lines: Line[], panels: Panel[]): Line[][] {
  const { blockGapFactor } = config().app.layout;
  const panelOf = (l: Line) => panels.find((p) => contains(p.bbox, center(l.bbox)))?.id ?? null;
  const sorted = [...lines].sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0]);
  const blocks: Line[][] = [];
  for (const l of sorted) {
    const pid = panelOf(l);
    const target = blocks.find((b) => {
      const last = b[b.length - 1];
      if (panelOf(last) !== pid) return false;
      const sizeOk = Math.max(l.size, last.size) / Math.max(0.1, Math.min(l.size, last.size)) < 1.35;
      const fontOk = l.font === last.font || l.font === "OCR" || Math.abs(l.size - last.size) < 0.25;
      const vgap = l.bbox[1] - last.bbox[3];
      const hOverlap = Math.min(l.bbox[2], last.bbox[2]) - Math.max(l.bbox[0], last.bbox[0]);
      const leftAligned = Math.abs(l.bbox[0] - last.bbox[0]) < last.size * 0.5;
      const centred = Math.abs(center(l.bbox)[0] - center(last.bbox)[0]) < last.size;
      return sizeOk && fontOk && vgap >= -last.size * 0.3 && vgap < last.size * (blockGapFactor - 1) && hOverlap > 0 && (leftAligned || centred);
    });
    if (target) target.push(l);
    else blocks.push([l]);
  }
  return blocks;
}

function absorbContained(blocks: Line[][]): Line[][] {
  const boxOf = (b: Line[]) => unionAll(b.map((l) => l.bbox));
  const out = blocks.map((b) => [...b]);
  for (let i = 0; i < out.length; i++) {
    const b = out[i];
    if (b.length !== 1) continue;
    const l = b[0];
    const hostIdx = out.findIndex((h, j) => {
      if (j === i || h.length < 2) return false;
      const hb = boxOf(h);
      const tol = l.size * 0.5;
      return Math.abs(h[0].size - l.size) < 0.25 && l.bbox[0] >= hb[0] - tol && l.bbox[2] <= hb[2] + tol && l.bbox[1] >= hb[1] - tol && l.bbox[3] <= hb[3] + tol;
    });
    if (hostIdx < 0) continue;
    const host = out[hostIdx];
    const target = host.find((h) => Math.abs(h.bbox[3] - l.bbox[3]) < l.size * 0.4);
    if (target) {
      const [left, right] = target.bbox[0] <= l.bbox[0] ? [target, l] : [l, target];
      const merged: Line = { ...left, chars: [...left.chars, { c: " ", b: [left.bbox[2], left.bbox[1], right.bbox[0], left.bbox[3]] }, ...right.chars], text: `${left.text} ${right.text}`, bbox: union(left.bbox, right.bbox) };
      host[host.indexOf(target)] = merged;
    } else {
      host.push(l);
      host.sort((a, c) => a.bbox[1] - c.bbox[1]);
    }
    out[i] = [];
  }
  return out.filter((b) => b.length);
}

function mergeTables(blocks: Line[][], panels: Panel[]): Line[][] {
  const panelOf = (l: Line) => panels.find((p) => contains(p.bbox, center(l.bbox)))?.id ?? null;
  const singles = blocks.filter((b) => b.length === 1);
  const rows: Line[][] = [];
  for (const b of [...singles].sort((x, y) => center(x[0].bbox)[1] - center(y[0].bbox)[1])) {
    const l = b[0];
    const row = rows.find((r) => panelOf(r[0]) === panelOf(l) && Math.abs(center(r[0].bbox)[1] - center(l.bbox)[1]) < Math.max(r[0].size, l.size) * 0.4);
    if (row) row.push(l);
    else rows.push([l]);
  }
  const tableRows = rows
    .map((r) => r.sort((a, b) => a.bbox[0] - b.bbox[0]))
    .flatMap((r) => {
      const parts: Line[][] = [[r[0]]];
      for (let i = 1; i < r.length; i++) {
        if (r[i].bbox[0] - r[i - 1].bbox[2] > r[i].size * 8) parts.push([]);
        parts[parts.length - 1].push(r[i]);
      }
      return parts;
    })
    .filter((r) => r.length >= 3);
  const tables: Line[][][] = [];
  for (const r of tableRows.sort((a, b) => a[0].bbox[1] - b[0].bbox[1])) {
    const rb = unionAll(r.map((l) => l.bbox));
    const t = tables.find((tb) => {
      const last = tb[tb.length - 1];
      const lb = unionAll(last.map((l) => l.bbox));
      return panelOf(last[0]) === panelOf(r[0]) && rb[1] - lb[3] < r[0].size * 2 && Math.min(rb[2], lb[2]) - Math.max(rb[0], lb[0]) > 0;
    });
    if (t) t.push(r);
    else tables.push([r]);
  }
  const inTable = new Set(tables.flat(2));
  const rest = blocks.filter((b) => !(b.length === 1 && inTable.has(b[0])));
  return [...rest, ...tables.map((t) => t.flat())];
}

function tableText(block: Line[]) {
  const rows: Line[][] = [];
  for (const l of block) {
    const r = rows.find((rr) => Math.abs(center(rr[0].bbox)[1] - center(l.bbox)[1]) < l.size * 0.4);
    if (r) r.push(l);
    else rows.push([l]);
  }
  return rows.map((r) => r.map((l) => l.text).join(" | ")).join("\n");
}

function detectBarcodes(fills: Fill[], mmPerUnit: number) {
  const cfg = config().app.barcode;
  const bars = fills
    .filter((f) => f.isRect && !f.dieline)
    .filter((f) => (f.bbox[2] - f.bbox[0]) * mmPerUnit <= cfg.maxBarWidthMm && (f.bbox[3] - f.bbox[1]) * mmPerUnit >= cfg.minBarHeightMm)
    .sort((a, b) => a.bbox[0] - b.bbox[0]);
  const groups: Fill[][] = [];
  for (const b of bars) {
    const g = groups.find((gr) => {
      const last = gr[gr.length - 1];
      return (b.bbox[0] - last.bbox[2]) * mmPerUnit < 3 && Math.abs(b.bbox[1] - last.bbox[1]) * mmPerUnit < cfg.heightToleranceMm;
    });
    if (g) g.push(b);
    else groups.push([b]);
  }
  return groups.filter((g) => g.length >= cfg.minBars).map((g) => unionAll(g.map((f) => f.bbox)));
}

function detectGraphics(fills: Fill[], images: Rect[], barcodes: Rect[], lines: Line[], panels: Panel[], mmPerUnit: number) {
  const cfg = config().app.graphics;
  const mm2 = (r: Rect) => area(r) * mmPerUnit * mmPerUnit;
  const panelArea = (r: Rect) => {
    const p = panels.find((pp) => contains(pp.bbox, center(r)));
    return p ? area(p.bbox) : Infinity;
  };
  const hasText = (r: Rect) => lines.some((l) => contains(r, center(l.bbox)));
  const candidates: Rect[] = [];
  for (const f of fills) {
    if (f.dieline) continue;
    if (barcodes.some((b) => overlapArea(b, f.bbox) > 0)) continue;
    if (area(f.bbox) > cfg.ignoreAreaFractionOfPanel * panelArea(f.bbox)) continue;
    if (f.isRect && hasText(f.bbox) && area(f.bbox) > 0) continue;
    if (f.isRect && f.color.every((c) => c >= 0.98)) continue;
    if (lines.some((l) => contains([l.bbox[0] - 1, l.bbox[1] - 1, l.bbox[2] + 1, l.bbox[3] + 1], center(f.bbox)) && area(f.bbox) <= area(l.bbox))) continue;
    candidates.push(f.bbox);
  }
  for (const im of images) if (area(im) <= cfg.ignoreAreaFractionOfPanel * panelArea(im)) candidates.push(im);
  const parent = candidates.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const gapUnits = cfg.mergeGapMm / mmPerUnit;
  for (let i = 0; i < candidates.length; i++)
    for (let j = i + 1; j < candidates.length; j++) if (gap(candidates[i], candidates[j]) <= gapUnits) parent[find(i)] = find(j);
  const clusters = new Map<number, Rect>();
  candidates.forEach((r, i) => {
    const k = find(i);
    clusters.set(k, clusters.has(k) ? union(clusters.get(k)!, r) : r);
  });
  return [...clusters.values()].filter((r) => mm2(r) >= cfg.minAreaMm2);
}

function sortKey(panels: Panel[]) {
  const order = new Map(panels.map((p, i) => [p.id, i]));
  return (a: Element, b: Element) => (order.get(a.panelId ?? "") ?? 99) - (order.get(b.panelId ?? "") ?? 99) || a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0];
}

export function assignPanels(elements: Element[], panels: Panel[]) {
  const withPanel = elements.map((e) => ({ ...e, panelId: panels.find((p) => contains(p.bbox, center(e.bbox)))?.id ?? null }));
  withPanel.sort(sortKey(panels));
  const counters = new Map<string, number>();
  return withPanel.map((e) => {
    const k = e.panelId ?? "none";
    const n = (counters.get(k) ?? 0) + 1;
    counters.set(k, n);
    return { ...e, block: n };
  });
}

export async function ingestArtwork(bytes: Uint8Array, fileName: string, mimeIn: string): Promise<Artwork> {
  const app = config().app;
  const mime = mimeFor(fileName, mimeIn);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const doc = mupdf.Document.openDocument(bytes, mime);
  const page = doc.loadPage(0);
  const b = page.getBounds();
  const pageRect: Rect = [0, 0, b[2] - b[0], b[3] - b[1]];
  const isPdf = mime === "application/pdf";
  const warnings: string[] = [];
  if (doc.countPages() > 1) warnings.push(`The file has ${doc.countPages()} pages; only the first page is read.`);
  const mmPerUnit = isPdf ? PT_MM : 25.4 / app.ocr.assumedImageDpi;
  const { segs, fills, images, guides, textObjs } = isPdf ? captureVectors(page) : { segs: [], fills: [], images: [], guides: [] as GuideText[], textObjs: [] as Glyph[][] };
  hideGuideLayers(doc);

  let lines = isPdf ? vectorLines(page, textObjs) : [];
  const charCount = lines.reduce((s, l) => s + l.text.replace(/\s/g, "").length, 0);
  let origin: "vector" | "ocr" = "vector";
  let ocrConf = new Map<Line, number>();
  if (charCount < app.ocr.minVectorCharsPerPage) {
    origin = "ocr";
    const r = await ocrLines(page);
    lines = r.lines;
    ocrConf = r.confidence;
    warnings.push(isPdf ? "No live text found (text is outlined). Text was read with OCR; check values carefully." : "Artwork is a raster image. Text was read with OCR; check values carefully.");
    if (!isPdf) warnings.push(`Physical size is unknown for raster files; millimetre positions assume ${app.ocr.assumedImageDpi} dpi.`);
  }
  const sourceKind = !isPdf ? "image" : origin === "ocr" ? "pdf-outlined" : "pdf-vector";

  let panels = detectPanels(segs, pageRect, mmPerUnit);
  if (panels[0]?.source === "page") warnings.push("No dieline found. Mark the panels on the artwork once so locations can name them.");

  const barcodeRects = detectBarcodes(fills, mmPerUnit);
  const graphics = detectGraphics(fills, images, barcodeRects, lines, panels, mmPerUnit);
  lines.forEach((l) => {
    const c = ocrConf.get(l);
    if (c !== undefined) l.conf = c;
  });
  const raw = { lines, barcodes: barcodeRects, graphics, origin };
  const elements = layoutElements(raw, panels, mmPerUnit);
  if (panels.length > 1) panels = guessPanelNames(panels, elements, mmPerUnit, nameFromGuides(panels, guides));
  if (!isPdf) warnings.push("Graphics cannot be separated from a flattened image; imagery checks rely on the text only.");

  return {
    fileName,
    mime,
    sha256,
    sourceKind,
    width: pageRect[2],
    height: pageRect[3],
    mmPerUnit,
    physicalScaleKnown: isPdf,
    renderScale: app.render.dpi / 72,
    panels,
    panelsConfirmed: false,
    elements,
    raw,
    warnings,
  };
}

export function layoutElements(raw: Artwork["raw"], panels: Panel[], mmPerUnit: number): Element[] {
  const { lines, barcodes, graphics, origin } = raw;
  const used = new Set<Line>();
  const elements: Element[] = [];
  for (const br of barcodes) {
    const below = lines.filter((l) => l.bbox[1] >= br[1] && l.bbox[1] <= br[3] + 8 / mmPerUnit && l.bbox[0] >= br[0] - 6 / mmPerUnit && l.bbox[2] <= br[2] + 6 / mmPerUnit && /^[\d\s]+$/.test(l.text));
    below.forEach((l) => used.add(l));
    const bbox = below.length ? unionAll([br, ...below.map((l) => l.bbox)]) : br;
    elements.push({ id: "", kind: "barcode", bbox: roundRect(bbox), text: below.map((l) => l.text).join(" "), lines: below, origin: "vector", panelId: null, block: 0, role: "barcode", roleSource: "geometry", barcodeValue: below.map((l) => l.text.replace(/\s/g, "")).join("") });
  }
  const textLines = lines.filter((l) => !used.has(l));
  for (const block of mergeTables(absorbContained(groupBlocks(textLines, panels)), panels)) {
    const conf = block.map((l) => l.conf).filter((c): c is number => c !== undefined);
    elements.push({
      id: "",
      kind: "text",
      bbox: roundRect(unionAll(block.map((l) => l.bbox))),
      text: block.length > 2 && block.some((l, i) => i > 0 && Math.abs(center(l.bbox)[1] - center(block[i - 1].bbox)[1]) < l.size * 0.4) ? tableText(block) : block.map((l) => l.text).join("\n"),
      lines: block.map((l) => ({ ...l, bbox: roundRect(l.bbox), size: Math.round(l.size * 100) / 100, chars: l.chars.map((c) => ({ c: c.c, b: roundRect(c.b) })) })),
      origin,
      ocrConfidence: conf.length ? Math.min(...conf) : undefined,
      panelId: null,
      block: 0,
      role: "other",
      roleSource: "none",
    });
  }
  for (const g of graphics) elements.push({ id: "", kind: "graphic", bbox: roundRect(g), text: "", lines: [], origin: "vector", panelId: null, block: 0, role: "imagery", roleSource: "geometry" });
  return assignPanels(elements, panels).map((e, i) => ({ ...e, id: `${e.kind === "text" ? "t" : e.kind === "barcode" ? "b" : "g"}${String(i + 1).padStart(3, "0")}` }));
}

export function renderPng(bytes: Uint8Array, mime: string, dpi: number) {
  const doc = mupdf.Document.openDocument(bytes, mime);
  hideGuideLayers(doc);
  const page = doc.loadPage(0);
  return page.toPixmap(mupdf.Matrix.scale(dpi / 72, dpi / 72), mupdf.ColorSpace.DeviceRGB, false, true).asPNG();
}

export function cropPng(bytes: Uint8Array, mime: string, rect: Rect, dpi: number) {
  const doc = mupdf.Document.openDocument(bytes, mime);
  hideGuideLayers(doc);
  const page = doc.loadPage(0);
  const s = dpi / 72;
  const pix = page.toPixmap(mupdf.Matrix.scale(s, s), mupdf.ColorSpace.DeviceRGB, false, true);
  const W = pix.getWidth(), H = pix.getHeight();
  const x0 = Math.max(0, Math.floor(rect[0] * s)), y0 = Math.max(0, Math.floor(rect[1] * s));
  const x1 = Math.min(W, Math.ceil(rect[2] * s)), y1 = Math.min(H, Math.ceil(rect[3] * s));
  const out = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, x1 - x0, y1 - y0], false);
  const src = pix.getPixels(), dst = out.getPixels();
  for (let y = 0; y < y1 - y0; y++) dst.set(src.subarray(((y + y0) * W + x0) * 3, ((y + y0) * W + x1) * 3), y * (x1 - x0) * 3);
  return out.asPNG();
}

export function contentHash(...parts: unknown[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export { PT_MM };
