import { config, type MarketConfig } from "../config";
import type { Element, Rect } from "../types";
import { unionAll } from "../artwork/geometry";

export type Mapped = { text: string; map: number[] };

export function normalizeMapped(input: string): Mapped {
  const eq = config().vocabulary.textEquivalences;
  let text = "";
  const map: number[] = [];
  let i = 0;
  while (i < input.length) {
    const hit = eq.find(([from]) => input.startsWith(from, i));
    const piece = hit ? (hit[1] === "and" && hit[0] === "&" ? " and " : hit[1]) : input[i];
    const len = hit ? hit[0].length : 1;
    for (const ch of piece.toLowerCase()) {
      const isSpace = /\s/.test(ch);
      if (isSpace && (text.endsWith(" ") || text.length === 0)) continue;
      text += isSpace ? " " : ch;
      map.push(i);
    }
    i += len;
  }
  while (text.endsWith(" ")) {
    text = text.slice(0, -1);
    map.pop();
  }
  return { text, map };
}

export const normalize = (s: string) => normalizeMapped(s).text;

export function flatElement(el: Element) {
  const chars: { c: string; b: Rect | null }[] = [];
  el.lines.forEach((l, li) => {
    if (li > 0) chars.push({ c: " ", b: null });
    for (const ch of l.chars) chars.push({ c: ch.c, b: ch.b });
  });
  return { text: chars.map((c) => c.c).join(""), chars };
}

export function rectFor(el: Element, start: number, end: number): Rect {
  const { chars } = flatElement(el);
  const boxes = chars.slice(start, end).map((c) => c.b).filter((b): b is Rect => !!b);
  return boxes.length ? unionAll(boxes) : el.bbox;
}

export function lineOf(el: Element, index: number) {
  let pos = 0;
  for (let li = 0; li < el.lines.length; li++) {
    const len = el.lines[li].chars.length;
    if (index < pos + len) return li + 1;
    pos += len + 1;
  }
  return el.lines.length;
}

export type Hit = { start: number; end: number; score: number; exact: boolean; text: string };

export function findExact(el: Element, needle: string): Hit[] {
  const hay = normalizeMapped(flatElement(el).text);
  const n = normalize(needle);
  if (!n) return [];
  const hits: Hit[] = [];
  let from = 0;
  const raw = flatElement(el).text;
  while (true) {
    const idx = hay.text.indexOf(n, from);
    if (idx < 0) break;
    const before = hay.text[idx - 1], after = hay.text[idx + n.length];
    const boundary = (!before || !/[a-z0-9]/.test(before) || !/[a-z0-9]/.test(n[0])) && (!after || !/[a-z0-9]/.test(after) || !/[a-z0-9]/.test(n[n.length - 1]));
    if (boundary) {
      const start = hay.map[idx], end = hay.map[idx + n.length - 1] + 1;
      hits.push({ start, end, score: 1, exact: true, text: raw.slice(start, end) });
    }
    from = idx + 1;
  }
  return hits;
}

function levenshtein(a: string, b: string) {
  if (a === b) return 0;
  const prev = new Array(b.length + 1).fill(0).map((_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

export const similarity = (a: string, b: string) => {
  const x = normalize(a), y = normalize(b);
  if (!x.length && !y.length) return 1;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
};

export function findFuzzy(el: Element, needle: string): Hit | null {
  const raw = flatElement(el).text;
  const hay = normalizeMapped(raw);
  const n = normalize(needle);
  if (!n || !hay.text) return null;
  const words: { s: number; e: number }[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(hay.text))) words.push({ s: m.index, e: m.index + m[0].length });
  const nWords = n.split(" ").length;
  let best: Hit | null = null;
  for (let len = Math.max(1, nWords - 2); len <= nWords + 2; len++)
    for (let i = 0; i + len <= words.length; i++) {
      const s = words[i].s, e = words[i + len - 1].e;
      const cand = hay.text.slice(s, e);
      const score = 1 - levenshtein(cand, n) / Math.max(cand.length, n.length);
      if (!best || score > best.score) {
        const start = hay.map[s], end = hay.map[e - 1] + 1;
        best = { start, end, score, exact: false, text: raw.slice(start, end) };
      }
    }
  return best;
}

export function wordRegex(term: string, flags = "gi") {
  const esc = normalize(term).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
  return new RegExp(`(?<![a-z0-9])${esc}(?:e?s)?(?![a-z0-9])`, flags);
}

export function findTerm(el: Element, term: string): Hit[] {
  const raw = flatElement(el).text;
  const hay = normalizeMapped(raw);
  const hits: Hit[] = [];
  for (const m of hay.text.matchAll(wordRegex(term))) {
    const start = hay.map[m.index!], end = hay.map[m.index! + m[0].length - 1] + 1;
    hits.push({ start, end, score: 1, exact: true, text: raw.slice(start, end) });
  }
  return hits;
}

export type Quantity = { value: number; unit: string; dimension: string; base: number; imperial: boolean; raw: string; start: number; end: number };

function unitTable(market: MarketConfig) {
  return market.quantities.flatMap((q) => q.aliases.map((a) => ({ alias: a, q }))).sort((a, b) => b.alias.length - a.alias.length);
}

export function parseQuantities(text: string, market: MarketConfig): Quantity[] {
  const table = unitTable(market);
  const alt = table.map((t) => t.alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s*")).join("|");
  const re = new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*(${alt})(?![a-zA-Z])`, "gi");
  const out: Quantity[] = [];
  for (const m of text.matchAll(re)) {
    const unitRaw = m[2].toLowerCase().replace(/\s+/g, " ");
    const hit = table.find((t) => t.alias.toLowerCase().replace(/\s+/g, " ") === unitRaw);
    if (!hit) continue;
    const value = Number(m[1].replace(",", "."));
    out.push({ value, unit: hit.q.id, dimension: hit.q.dimension, base: value * hit.q.toBase, imperial: !!hit.q.imperial, raw: m[0], start: m.index!, end: m.index! + m[0].length });
  }
  return out;
}

export function formatQuantity(base: number, unitId: string, market: MarketConfig, like?: string) {
  const q = market.quantities.find((x) => x.id === unitId)!;
  const v = base / q.toBase;
  const num = q.decimals !== undefined ? v.toFixed(q.decimals) : String(Number(v.toFixed(3)));
  const sep = like && /\d\s+\S/.test(like) ? " " : like ? "" : " ";
  const unitText = like ? like.replace(/^[\d.,]+\s*/, "") : q.aliases[0];
  return `${num}${sep}${unitText}`;
}

export function sentences(text: string) {
  const out: { text: string; start: number; end: number }[] = [];
  const re = /[^.!?\n]+(?:[.!?]+(?=\s|$)|$)/g;
  let quoteDepth = 0;
  let buf = "";
  let bufStart = 0;
  for (const m of text.matchAll(re)) {
    if (!buf) bufStart = m.index!;
    buf += m[0];
    quoteDepth = (buf.match(/["“”]/g) ?? []).length % 2;
    if (quoteDepth === 0) {
      out.push({ text: buf.trim(), start: bufStart, end: m.index! + m[0].length });
      buf = "";
    }
  }
  if (buf.trim()) out.push({ text: buf.trim(), start: bufStart, end: text.length });
  return out;
}

export function verifyQuote(email: string, quote: string) {
  const e = normalizeMapped(email);
  const q = normalize(quote);
  if (!q) return null;
  const idx = e.text.indexOf(q);
  if (idx < 0) return null;
  const start = e.map[idx], end = e.map[idx + q.length - 1] + 1;
  const sentence = sentences(email).find((s) => start >= s.start && start < s.end);
  return { start, end, exact: email.slice(start, end), sentence: sentence?.text ?? email.slice(start, end) };
}

export const inEmail = (email: string, value: string) => normalize(email).includes(normalize(value));
