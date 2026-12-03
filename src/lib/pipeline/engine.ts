import { config, type MarketConfig, type Rule } from "../config";
import type { Answer, Artwork, Change, Element, Panel, Question, Rect, Row, Source } from "../types";
import { area, unionAll } from "../artwork/geometry";
import { elementName, location, roleLabel } from "./roles";
import { findExact, findFuzzy, findTerm, flatElement, formatQuantity, lineOf, normalize, parseQuantities, rectFor, similarity, type Quantity } from "./text";
import { specValue, type Spec } from "./spec";

type Level = "high" | "medium" | "low";
type AnswerState = { status: "answered"; optionId: string | null; value: string | null; elementId: string | null; label: string } | { status: "skipped" } | null;
type IngredientEdit = { change: Change; rule: Rule; apply: (items: Item[]) => Item[]; blocked: string | null; questionId: string | null; source: Source };
type Item = { text: string };

export type EngineInput = { art: Artwork; market: MarketConfig; email: string; changes: Change[]; answers: Answer[]; spec: Spec | null };
export type EngineOutput = { questions: Question[]; rows: Row[]; keep: Record<string, string>; notes: string[] };

const KEEP = "__keep__";

function fill(t: string, vars: Record<string, string | number | null | undefined>) {
  return t.replace(/\{(\w+)\}/g, (_, k) => (vars[k] === undefined || vars[k] === null ? `{${k}}` : String(vars[k])));
}

function matchCase(sample: string, replacement: string) {
  if (sample === sample.toUpperCase() && /[A-Z]/.test(sample)) return replacement.toUpperCase();
  if (/^[A-Z]/.test(sample)) return replacement.replace(/\b([a-z])/g, (m) => m.toUpperCase());
  return replacement.toLowerCase();
}

function splitTopLevel(body: string) {
  const items: string[] = [];
  let depth = 0, cur = "";
  for (const ch of body) {
    if ("([".includes(ch)) depth++;
    if (")]".includes(ch)) depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      items.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) items.push(cur.trim());
  return items;
}

export function runEngine(input: EngineInput): EngineOutput {
  const { art, market, email, changes, spec } = input;
  const cfg = config();
  const vocab = cfg.vocabulary;
  const answers = new Map(input.answers.map((a) => [a.questionId, a]));
  const questions: Question[] = [];
  const rows: Row[] = [];
  const keep: Record<string, string> = {};
  const notes: string[] = [];
  const ingredientEdits = new Map<string, IngredientEdit[]>();
  const removedTerms = new Map<string, string[]>();
  const asked = new Set<string>();
  const texts = art.elements.filter((e) => e.kind === "text");
  const byRole = (role: string) => art.elements.filter((e) => e.role === role);
  const mmArea = (p: Panel) => area(p.bbox) * art.mmPerUnit * art.mmPerUnit;

  const ask = (q: Omit<Question, "allowElementPick"> & { allowElementPick?: boolean }): AnswerState => {
    if (!questions.some((x) => x.id === q.id)) questions.push({ allowElementPick: false, ...q });
    const a = answers.get(q.id);
    if (!a) return null;
    if (a.status === "skipped") return { status: "skipped" };
    const opt = q.options.find((o) => o.id === a.optionId);
    return { status: "answered", optionId: a.optionId, value: opt ? opt.value : a.value, elementId: a.elementId ?? null, label: opt ? opt.label : a.value ?? "" };
  };
  const blockedText = (q: { text: string }, st: AnswerState) =>
    st?.status === "skipped" ? `Question skipped: ${q.text}` : `Waiting for an answer: ${q.text}`;
  const qText = (id: string) => questions.find((q) => q.id === id)?.text ?? "";

  const level = (el: Element | null, l: Level, basis: string) => {
    if (el?.origin === "ocr") return { level: (l === "high" ? "medium" : "low") as Level, basis: `${basis}, OCR-read text${el.ocrConfidence ? ` (${Math.round(el.ocrConfidence * 100)}%)` : ""}` };
    if (el?.roleSource === "model" && l === "high") return { level: "medium" as Level, basis: `${basis}, element role from model` };
    return { level: l, basis };
  };
  const emailSrc = (c: Change): Source =>
    c.source === "user" ? { type: "user", text: `Change added by user: ${c.summary}` } : { type: "email", quote: c.quote, text: `Email: “${c.quote}”` };
  const ruleSrc = (r: Rule, extra = ""): Source => ({ type: "rule", ruleId: r.id, text: `Rule ${r.id}${extra}` });
  const userSrc = (qid: string, st: AnswerState): Source =>
    ({ type: "user", questionId: qid, text: `Your answer: “${st && st.status === "answered" ? st.label : ""}” (to: ${qText(qid)})` });

  const addRow = (r: Omit<Row, "location" | "highlight" | "element"> & { rect?: Rect; line?: number; elementLabel?: string }) => {
    const el = art.elements.find((e) => e.id === r.elementId);
    const panel = art.panels.find((p) => p.id === r.elementId);
    const rect = r.rect ?? el?.bbox ?? panel?.bbox ?? [0, 0, art.width, art.height];
    const loc = el ? location(art, el, rect, r.line) : `${panel?.name ?? "Artwork"} panel › ${r.elementLabel ?? "area"}`;
    const { rect: _r, line: _l, elementLabel, ...rest } = r;
    if (rows.some((x) => x.id === r.id)) return;
    rows.push({ ...rest, element: elementLabel ?? (el ? elementName(el) : panel ? `${panel.name} panel` : "Artwork"), location: loc, highlight: rect });
  };

  const elementOptions = (q: string) => ({ allowElementPick: true, freeTextLabel: q });

  const principal = art.panels.find((p) => p.name.toLowerCase() === market.netQuantityNumeralHeight.principalPanel.toLowerCase()) ?? null;

  for (const change of changes) {
    for (const rule of cfg.rules.rules) {
      if (!rule.when.kinds.includes(change.kind)) continue;
      const summary = rule.once ? changes.filter((c) => rule.when.kinds.includes(c.kind)).map((c) => c.summary.replace(/\.$/, "")).join("; ") : change.summary;
      const vars = { from: change.from, to: change.to, target: change.target, summary, quote: change.quote };
      if (rule.when.fromIn) {
        const list = (vocab as unknown as Record<string, string[]>)[rule.when.fromIn] ?? [];
        if (!change.from || !list.some((t) => normalize(change.from!).includes(normalize(t)))) continue;
      }
      if (rule.once && asked.has(rule.id)) continue;
      const qid = (k = "") => `${rule.id}:${rule.once ? "all" : change.id}${k ? `:${k}` : ""}`;

      switch (rule.op) {
        case "replace_quantity_everywhere": {
          const from = change.from ? parseQuantities(change.from, market)[0] : undefined;
          const to = change.to ? parseQuantities(change.to, market)[0] : undefined;
          if (!from || !to || from.dimension !== to.dimension) {
            const st = ask({ id: qid("values"), type: "missing", ruleId: rule.id, changeId: change.id, text: `What are the old and new net quantities? The email change “${change.summary}” does not state both with units.`, why: "Quantities are needed to find every occurrence.", elementIds: [], options: [], allowFreeText: true, freeTextLabel: "e.g. 480 g → 600 g" });
            if (st?.status === "answered" && st.value) notes.push(`Quantity answer recorded: ${st.value}. Edit the change in step 2 to apply it.`);
            break;
          }
          let found = 0;
          for (const el of texts) {
            const flat = flatElement(el).text;
            const qs = parseQuantities(flat, market).filter((q) => q.dimension === from.dimension);
            const hits = qs.filter((q) => (q.imperial ? Math.abs(q.base - from.base) / from.base < 0.02 : Math.abs(q.base - from.base) / from.base < 0.005));
            if (!hits.length) continue;
            found++;
            let next = flat;
            for (const h of [...hits].sort((a, b) => b.start - a.start)) next = next.slice(0, h.start) + formatQuantity(to.base, h.unit, market, h.raw) + next.slice(h.end);
            const imperial = hits.some((h) => h.imperial);
            addRow({
              id: `${rule.id}:${change.id}:${el.id}`,
              elementId: el.id,
              current: flat,
              next,
              rect: unionAll(hits.map((h) => rectFor(el, h.start, h.end))),
              line: lineOf(el, hits[0].start),
              reason: fill(rule.reason, vars) + (imperial && rule.imperialReason ? ` ${fill(rule.imperialReason, vars)}` : ""),
              source: emailSrc(change),
              confidence: level(el, "high", "exact match of quantity and unit"),
              blocked: null,
              note: null,
              changeId: change.id,
              questionId: null,
              ruleId: rule.id,
            });
          }
          if (!found) {
            const st = ask({ id: qid("missing"), type: "conflict", ruleId: rule.id, changeId: change.id, text: `The email says the pack is ${change.from}, but ${change.from} does not appear on the artwork. Which element shows the net quantity?`, why: "The email and the artwork disagree.", elementIds: byRole("net_quantity").map((e) => e.id), options: [{ id: "none", label: "There is no net quantity on the artwork", value: null }], allowFreeText: false, ...elementOptions("") });
            if (st?.status === "answered" && st.elementId) {
              const el = art.elements.find((e) => e.id === st.elementId);
              if (el) addRow({ id: `${rule.id}:${change.id}:${el.id}`, elementId: el.id, current: flatElement(el).text, next: `Update net quantity to ${change.to}`, reason: fill(rule.reason, vars), source: userSrc(qid("missing"), st), confidence: { level: "medium", basis: "element chosen by user" }, blocked: null, note: null, changeId: change.id, questionId: qid("missing"), ruleId: rule.id });
            }
          }
          break;
        }

        case "check_numeral_height": {
          const to = change.to ? parseQuantities(change.to, market)[0] : undefined;
          if (!to) break;
          const nq = market.netQuantityNumeralHeight;
          const qtyRows = rows.filter((r) => r.changeId === change.id && r.ruleId === "quantity.every-occurrence");
          if (!principal) {
            notes.push(`No panel is named “${nq.principalPanel}”, so the net quantity type-height check (${nq.reference}) was not run. Name the panels in step 3.`);
            break;
          }
          const areaCm2 = mmArea(principal) / 100;
          const band = nq.bands.find((b) => b.maxPanelAreaCm2 === null || areaCm2 <= b.maxPanelAreaCm2)!;
          const onPdp = qtyRows.filter((r) => art.elements.find((e) => e.id === r.elementId)?.panelId === principal.id);
          for (const r of onPdp) {
            const el = art.elements.find((e) => e.id === r.elementId)!;
            const size = Math.max(...el.lines.map((l) => l.size));
            const h = size * nq.capHeightRatio * art.mmPerUnit;
            const ok = h >= band.minHeightMm;
            const msg = `${fill(rule.reason, { min: band.minHeightMm, panelArea: Math.round(areaCm2), reference: nq.reference })} Current numerals ≈ ${h.toFixed(1)} mm${art.physicalScaleKnown ? "" : " (scale assumed)"}: ${ok ? "keep at least this size" : "BELOW the minimum, enlarge"}.`;
            r.note = r.note ? `${r.note} ${msg}` : msg;
            if (!ok) r.confidence = { level: "medium", basis: `${r.confidence.basis}; legal size check failed` };
          }
          const imperialUnit = market.quantities.find((q) => q.imperial && q.dimension === to.dimension);
          const metricUnit = market.quantities.find((q) => !q.imperial && q.dimension === to.dimension && q.toBase === 1) ?? market.quantities.find((q) => !q.imperial && q.dimension === to.dimension)!;
          const declaration = fill(nq.declarationFormat, {
            metric: formatQuantity(to.base, metricUnit.id, market),
            imperial: imperialUnit ? formatQuantity(to.base, imperialUnit.id, market) : "",
          });
          if (nq.requireOnPrincipalPanel && !onPdp.length) {
            const b = principal.bbox;
            const h = b[3] - b[1];
            addRow({
              id: `${rule.id}:${change.id}:pdp`,
              elementId: principal.id,
              elementLabel: `Net quantity on ${principal.name} panel`,
              current: "(no net quantity declaration on this panel)",
              next: `Add “${declaration}”${nq.placement ? ` in the ${nq.placement}` : ""}, numerals at least ${band.minHeightMm} mm high.`,
              rect: [b[0], b[3] - h * 0.3, b[2], b[3]],
              reason: `${market.name} rules require the net quantity on the ${nq.principalPanel.toLowerCase()} panel (${nq.reference}). The artwork shows it elsewhere only.`,
              source: ruleSrc(rule, ` (${market.name})`),
              confidence: { level: "medium", basis: "rule-inferred from market rules" },
              blocked: null,
              note: null,
              changeId: change.id,
              questionId: null,
              ruleId: rule.id,
            });
          } else if (nq.requiredUnitSystems.includes("imperial") && imperialUnit) {
            for (const r of onPdp) {
              if (parseQuantities(r.next, market).some((q) => q.imperial)) continue;
              r.next = `${r.next} → as “${declaration}” (both units required)`;
              r.note = `${r.note ?? ""} ${market.name} requires metric and US customary units on the ${nq.principalPanel.toLowerCase()} panel.`.trim();
            }
          }
          break;
        }

        case "recompute_servings": {
          const to = change.to ? parseQuantities(change.to, market)[0] : undefined;
          const from = change.from ? parseQuantities(change.from, market)[0] : undefined;
          if (!to) break;
          const sizeRe = vocab.servingSizePatterns.map((p) => new RegExp(p, "i"));
          const perRe = vocab.servingsPerPackPatterns.map((p) => new RegExp(p, "i"));
          const servingEls = texts.filter((e) => e.role === "servings" || perRe.some((r) => r.test(flatElement(e).text)) || sizeRe.some((r) => r.test(flatElement(e).text)));
          let servingSize: Quantity | null = null;
          let sizeEl: Element | null = null;
          for (const el of servingEls) {
            const flat = flatElement(el).text;
            for (const r of sizeRe) {
              const m = flat.match(r);
              const q = m?.[1] ? parseQuantities(`${m[1]} ${m[2] ?? ""}`, market)[0] : undefined;
              if (q) {
                servingSize = q;
                sizeEl = el;
                break;
              }
            }
            if (servingSize) break;
            if (!/serving size/i.test(flat)) continue;
            const neighbour = texts.find((t) => t.id !== el.id && t.panelId === el.panelId && Math.abs(t.bbox[3] - el.bbox[3]) < 3 && t.bbox[0] > el.bbox[0]);
            const n = neighbour ? flatElement(neighbour).text.match(/^\s*(\d+(?:\.\d+)?)\s*([a-zA-Z]*)\s*$/) : null;
            if (!n) continue;
            const assumed = !n[2] && from ? market.quantities.find((x) => x.id === from.unit)!.aliases[0] : "";
            const q = parseQuantities(`${n[1]} ${n[2] || assumed}`, market)[0];
            if (q) {
              servingSize = q;
              sizeEl = neighbour!;
              if (!n[2]) notes.push(`Serving size “${n[1]}” has no unit on the artwork; ${q.unit} was assumed from the net quantity.`);
              break;
            }
          }
          const perEl = servingEls.find((e) => perRe.some((r) => r.test(flatElement(e).text)));
          if (!perEl) break;
          const flat = flatElement(perEl).text;
          const m = perRe.map((r) => r.exec(flat)).find(Boolean)!;
          const currentCount = Number(m[1]);
          const numStart = m.index + m[0].indexOf(m[1]);
          const rect = rectFor(perEl, numStart, numStart + m[1].length);
          if (!servingSize) {
            const st = ask({ id: qid("size"), type: "missing", ruleId: rule.id, changeId: change.id, text: `Servings per pack (${currentCount}) depends on the serving size, which could not be read from the artwork. What is the serving size?`, why: "Needed to recalculate servings per pack.", elementIds: [perEl.id], options: [], allowFreeText: true, freeTextLabel: "e.g. 40 g" });
            const q = st?.status === "answered" && st.value ? parseQuantities(st.value, market)[0] : undefined;
            if (q) servingSize = q;
            else {
              addRow({ id: `${rule.id}:${change.id}`, elementId: perEl.id, current: flat, next: "(recalculate once serving size is known)", rect, reason: fill(rule.reason, { ...vars, newQty: change.to, serving: "?", servings: "?" }), source: ruleSrc(rule), confidence: level(perEl, "medium", "rule-inferred"), blocked: blockedText({ text: qText(qid("size")) }, st), note: null, changeId: change.id, questionId: qid("size"), ruleId: rule.id });
              break;
            }
          }
          const exact = to.base / servingSize.base;
          const consistency = from ? from.base / servingSize.base : null;
          const why = consistency !== null && Math.abs(consistency - currentCount) > 0.6 ? ` Note: on the current artwork ${currentCount} × ${servingSize.raw.trim()} = ${Math.round(currentCount * servingSize.base)} ${servingSize.unit === "g" || servingSize.unit === "ml" ? servingSize.unit : ""}, which does not match ${change.from}. Check the serving size too.` : "";
          let nextCount: string;
          let source: Source = ruleSrc(rule);
          let blocked: string | null = null;
          let questionId: string | null = null;
          if (Math.abs(exact - Math.round(exact)) < 0.01 && !why) nextCount = String(Math.round(exact));
          else {
            const id = qid("round");
            questionId = id;
            const opts = [
              { id: "about", label: `about ${Math.round(exact)}`, value: `about ${Math.round(exact)}` },
              { id: "round", label: String(Math.round(exact)), value: String(Math.round(exact)) },
              { id: "one", label: exact.toFixed(1), value: exact.toFixed(1) },
            ];
            const st = ask({ id, type: "missing", ruleId: rule.id, changeId: change.id, text: fill(rule.question ?? "", { exact: exact.toFixed(2) }), why: `${change.to} ÷ ${servingSize.raw.trim()} = ${exact.toFixed(2)}.${why}`, elementIds: [perEl.id, ...(sizeEl ? [sizeEl.id] : [])], options: opts, allowFreeText: true, freeTextLabel: "Other wording" });
            if (st?.status === "answered") {
              nextCount = st.value ?? st.label;
              source = userSrc(id, st);
            } else {
              nextCount = opts[0].value!;
              blocked = blockedText({ text: qText(id) }, st);
            }
          }
          const replaced = /^about\s/i.test(nextCount) && /about/i.test(m[0]) ? nextCount.replace(/^about\s*/i, "") : nextCount;
          addRow({
            id: `${rule.id}:${change.id}`,
            elementId: perEl.id,
            current: flat,
            next: flat.slice(0, numStart) + replaced + flat.slice(numStart + m[1].length),
            rect,
            line: lineOf(perEl, numStart),
            reason: fill(rule.reason, { ...vars, newQty: change.to, serving: servingSize.raw.trim(), servings: exact.toFixed(2) }),
            source,
            confidence: level(perEl, blocked ? "medium" : "high", "rule-inferred calculation"),
            blocked,
            note: why ? why.trim() : null,
            changeId: change.id,
            questionId,
            ruleId: rule.id,
          });
          break;
        }

        case "flag_role": {
          let els = byRole(rule.role!).filter((e) => e.kind === "text");
          if (rule.onlyIfPatterns) {
            const pats = ((vocab as unknown as Record<string, string[]>)[rule.onlyIfPatterns] ?? []).map((p) => new RegExp(p, "i"));
            els = els.filter((e) => pats.some((p) => p.test(e.text)));
          }
          if (!els.length) break;
          asked.add(rule.id);
          const id = qid();
          const groups = new Map<string, Element[]>();
          for (const e of els) groups.set(e.panelId ?? "", [...(groups.get(e.panelId ?? "") ?? []), e]);
          const firstText = flatElement(els[0]).text;
          const st = ask({
            id,
            type: "missing",
            ruleId: rule.id,
            changeId: rule.once ? null : change.id,
            text: fill(rule.question ?? "", { ...vars, text: firstText.length > 80 ? `${firstText.slice(0, 77)}…` : firstText }),
            why: fill(rule.reason, vars),
            elementIds: els.map((e) => e.id),
            options: rule.keepOption ? [{ id: "keep", label: rule.keepOption, value: KEEP }] : [],
            allowFreeText: true,
            freeTextLabel: "New value",
          });
          if (st?.status === "answered" && st.value === KEEP) {
            for (const e of els) keep[e.id] = `${rule.keepOption} (your answer)`;
            break;
          }
          for (const [, g] of groups) {
            const lead = g[0];
            const rect = unionAll(g.map((e) => e.bbox));
            addRow({
              id: `${rule.id}:${rule.once ? "all" : change.id}:${lead.id}`,
              elementId: lead.id,
              elementLabel: `${roleLabel(rule.role!)}${g.length > 1 ? ` (${g.length} blocks)` : ""}`,
              current: g.map((e) => flatElement(e).text).join(" / "),
              next: st?.status === "answered" ? substituteMoney(g.map((e) => flatElement(e).text).join(" / "), st.value ?? st.label, market) : "(new value needed)",
              rect,
              reason: fill(rule.reason, vars),
              source: st?.status === "answered" ? userSrc(id, st) : ruleSrc(rule),
              confidence: level(lead, "medium", "rule-inferred"),
              blocked: st?.status === "answered" ? null : blockedText({ text: qText(id) }, st),
              note: null,
              changeId: rule.once ? null : change.id,
              questionId: id,
              ruleId: rule.id,
            });
          }
          break;
        }

        case "derive_unit_price": {
          if (!market.unitSalePrice) break;
          const to = change.to ? parseQuantities(change.to, market)[0] : undefined;
          const el = byRole(rule.role!).find((e) => e.kind === "text");
          if (!to || !el) break;
          const priceQ = `${rule.dependsOn}:${change.id}`;
          const a = answers.get(priceQ);
          const priceEl = byRole("price")[0];
          const sym = market.currency.symbols.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
          const num = (s: string) => {
            const m = s.match(new RegExp(`(?:${sym})?\\s*(\\d+(?:[.,]\\d+)?)`));
            return m ? Number(m[1].replace(",", ".")) : null;
          };
          let price: number | null = null;
          if (a?.status === "answered") price = a.optionId === "keep" ? (priceEl ? num(flatElement(priceEl).text) : null) : num(a.value ?? "");
          const band = market.unitSalePrice.bands.find((b) => b.maxBaseQty === null || to.base <= b.maxBaseQty)!;
          const flat = flatElement(el).text;
          const label = to.dimension === "volume" ? band.volumeLabel : band.label;
          const rule2 = `${market.unitSalePrice.reference}: ${label}`;
          if (price === null) {
            addRow({ id: `${rule.id}:${change.id}`, elementId: el.id, current: flat, next: "(calculated once the new MRP is known)", reason: fill(rule.reason, { ...vars, rule: rule2 }), source: ruleSrc(rule), confidence: level(el, "medium", "rule-inferred calculation"), blocked: a?.status === "skipped" ? "The MRP question was skipped, so the unit price cannot be calculated." : "Waiting for the new MRP.", note: null, changeId: change.id, questionId: priceQ, ruleId: rule.id });
            break;
          }
          const unitPrice = (price / to.base) * band.perBaseQty;
          const f = 10 ** market.currency.decimals;
          const formatted = (Math.round(Number((unitPrice * f).toFixed(6))) / f).toFixed(market.currency.decimals);
          const m = flat.match(new RegExp(`((?:${sym})\\s*)(\\d+(?:[.,]\\d+)?)`));
          let next = m ? flat.replace(m[0], `${m[1]}${formatted}`) : `${flat} → ${formatted} ${label}`;
          next = next.replace(/per\s+(g|kg|ml|l)\b/i, label);
          addRow({ id: `${rule.id}:${change.id}`, elementId: el.id, current: flat, next, reason: fill(rule.reason, { ...vars, rule: rule2 }), source: { ...ruleSrc(rule), text: `Rule ${rule.id}: ${price} ÷ ${change.to} × ${band.perBaseQty}` }, confidence: level(el, "high", "rule-inferred calculation"), blocked: null, note: null, changeId: change.id, questionId: priceQ, ruleId: rule.id });
          break;
        }

        case "edit_ingredient_list":
        case "restrict_ingredient": {
          const lists = byRole("ingredients").filter((e) => e.kind === "text");
          if (!lists.length) {
            ask({ id: qid("nolist"), type: "missing", ruleId: rule.id, changeId: change.id, text: `No ingredient list was recognised on the artwork. Which element is the ingredient list?`, why: `Needed for: ${change.summary}`, elementIds: [], options: [{ id: "none", label: "There is no ingredient list on this pack", value: null }], allowFreeText: false, ...elementOptions("") });
            break;
          }
          for (const el of lists) {
            const prefixRe = new RegExp(vocab.ingredientListPrefix, "i");
            const flat = flatElement(el).text;
            const pm = flat.match(prefixRe);
            const body = pm ? flat.slice(pm.index! + pm[0].length) : flat;
            const items = splitTopLevel(body);
            const edits = ingredientEdits.get(el.id) ?? [];
            const quidRe = new RegExp(vocab.quidPattern, "i");
            if (rule.op === "restrict_ingredient") {
              const term = change.target;
              const idx = items.findIndex((it) => findTerm({ ...el, lines: [{ text: it, bbox: el.bbox, size: 0, font: "", chars: [...it].map((c) => ({ c, b: el.bbox })) }] }, term).length > 0);
              if (idx < 0 || !change.to) continue;
              const item = items[idx];
              if (normalize(item.replace(/[.]$/, "")) === normalize(change.to)) continue;
              const id = qid(el.id);
              const head = item.replace(/\s*\(.*$/, "").trim();
              const sub = item.match(/\((.*)\)/)?.[1] ?? "";
              removedTerms.set(change.id, splitTopLevel(sub.replace(/\b(and|in varying proportions|varying proportions)\b/gi, ",")).map((s) => s.trim()).filter((s) => s && !normalize(s).includes(normalize(change.to!)) && !normalize(change.to!).includes(normalize(s))));
              const opts = [
                { id: "plain", label: matchCase(head, change.to), value: matchCase(head, change.to) },
                { id: "category", label: `${head} (${matchCase(head, change.to)})`, value: `${head} (${matchCase(head, change.to)})` },
              ];
              const st = ask({ id, type: "conflict", ruleId: rule.id, changeId: change.id, text: fill(rule.conflictQuestion ?? "", { ...vars, item }), why: "The email and the current declaration disagree, and the declaration wording is a labelling decision.", elementIds: [el.id], options: opts, allowFreeText: true, freeTextLabel: "Other declaration" });
              const value = st?.status === "answered" ? st.value ?? st.label : opts[0].value!;
              edits.push({
                change,
                rule,
                apply: (its) => its.map((it) => (normalize(it.text) === normalize(item) ? { text: value } : it)),
                blocked: st?.status === "answered" ? null : blockedText({ text: qText(id) }, st),
                questionId: id,
                source: st?.status === "answered" ? userSrc(id, st) : emailSrc(change),
              });
              ingredientEdits.set(el.id, edits);
              continue;
            }
            const fromTerm = change.from;
            if (change.kind === "ingredient_add") {
              if (!change.to) continue;
              const id = qid(el.id);
              const st = ask({ id, type: "missing", ruleId: rule.id, changeId: change.id, text: fill(rule.addQuestion ?? "", vars), why: "Ingredients are declared in descending order by weight.", elementIds: [el.id], options: [{ id: "end", label: "Add at the end without a percentage", value: "end" }], allowFreeText: true, freeTextLabel: "Percentage, e.g. 5" });
              const pct = st?.status === "answered" && st.value !== "end" ? Number(st.value) : null;
              const newItem = `${matchCase(items[0] ?? "A", change.to)}${pct ? ` (${pct}%)` : ""}`;
              edits.push({ change, rule, apply: (its) => reorder([...its, { text: newItem }], quidRe), blocked: st?.status === "answered" ? null : blockedText({ text: qText(id) }, st), questionId: id, source: emailSrc(change) });
              ingredientEdits.set(el.id, edits);
              continue;
            }
            if (!fromTerm) continue;
            const idx = items.findIndex((it) => new RegExp(`(?<![a-z])${normalize(fromTerm).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i").test(normalize(it)));
            if (idx < 0) {
              ask({ id: qid(`${el.id}:notfound`), type: "conflict", ruleId: rule.id, changeId: change.id, text: `The email changes “${fromTerm}”, but the ingredient list does not contain it. Is it declared under another name?`, why: "The email and the artwork disagree.", elementIds: [el.id], options: [{ id: "absent", label: `${fromTerm} is not in this product`, value: null }], allowFreeText: true, freeTextLabel: "Name used on the pack" });
              continue;
            }
            const item = items[idx];
            if (change.kind === "ingredient_remove") {
              edits.push({ change, rule, apply: (its) => its.filter((it) => normalize(it.text) !== normalize(item)), blocked: null, questionId: null, source: emailSrc(change) });
              ingredientEdits.set(el.id, edits);
              continue;
            }
            const quid = item.match(quidRe);
            const word = item.match(new RegExp(fromTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"))?.[0] ?? fromTerm;
            const renamed = item.replace(word, matchCase(word, change.to ?? ""));
            let newItem = renamed;
            let blocked: string | null = null;
            let questionId: string | null = null;
            let source = emailSrc(change);
            if (quid) {
              const id = qid(el.id);
              questionId = id;
              const st = ask({
                id,
                type: "missing",
                ruleId: rule.id,
                changeId: change.id,
                text: fill(rule.quidQuestion ?? "", { ...vars, pct: quid[1] }),
                why: "Percentage declarations (QUID) come from the recipe; they cannot be assumed.",
                elementIds: [el.id],
                options: [
                  { id: "same", label: `Same as before (${quid[1]}%)`, value: quid[1] },
                  { id: "none", label: "Do not declare a percentage", value: "" },
                ],
                allowFreeText: true,
                freeTextLabel: "Percentage, e.g. 7",
              });
              if (st?.status === "answered") {
                const pct = (st.value ?? "").replace(/%/g, "").trim();
                newItem = pct ? renamed.replace(quidRe, `(${pct}%)`) : renamed.replace(quidRe, "").trim();
                source = userSrc(id, st);
              } else {
                newItem = renamed.replace(quidRe, "(?%)");
                blocked = blockedText({ text: qText(id) }, st);
              }
            }
            edits.push({ change, rule, apply: (its) => reorder(its.map((it) => (normalize(it.text) === normalize(item) ? { text: newItem } : it)), quidRe), blocked, questionId, source });
            ingredientEdits.set(el.id, edits);
          }
          break;
        }

        case "find_mentions": {
          const terms = change.kind === "ingredient_restrict" ? removedTerms.get(change.id) ?? [] : change.from ? [change.from] : [];
          const exclude = new Set(rule.excludeRoles ?? []);
          for (const term of terms) {
            for (const el of texts) {
              if (exclude.has(el.role)) continue;
              const hits = findTerm(el, term);
              if (!hits.length) continue;
              const flat = flatElement(el).text;
              const id = qid(`${el.id}:${normalize(term)}`);
              const sentences = flat.split(/(?<=[.!?])\s+/);
              const removed = sentences.filter((s) => !findTerm({ ...el, lines: [{ text: s, bbox: el.bbox, size: 0, font: "", chars: [...s].map((c) => ({ c, b: el.bbox })) }] }, term).length).join(" ");
              const opts = [
                ...(change.to ? [{ id: "swap", label: `Replace “${hits[0].text}” with “${matchCase(hits[0].text, change.to)}”`, value: hits.reduceRight((acc, h) => acc.slice(0, h.start) + matchCase(h.text, change.to!) + acc.slice(h.end), flat) }] : []),
                { id: "drop", label: removed.trim() ? "Remove the sentence that mentions it" : "Remove this text", value: removed.trim() || "(remove)" },
              ];
              const st = ask({ id, type: "missing", ruleId: rule.id, changeId: change.id, text: fill(rule.question ?? "", { ...vars, term, text: flat.length > 140 ? `${flat.slice(0, 137)}…` : flat }), why: fill(rule.reason, { ...vars, term }), elementIds: [el.id], options: opts, allowFreeText: true, freeTextLabel: "New wording" });
              addRow({
                id: `${rule.id}:${change.id}:${el.id}:${normalize(term)}`,
                elementId: el.id,
                current: flat,
                next: st?.status === "answered" ? st.value ?? st.label : opts[0].value ?? "(new wording needed)",
                rect: unionAll(hits.map((h) => rectFor(el, h.start, h.end))),
                line: lineOf(el, hits[0].start),
                reason: fill(rule.reason, { ...vars, term }),
                source: st?.status === "answered" ? userSrc(id, st) : ruleSrc(rule),
                confidence: level(el, "high", "exact word match"),
                blocked: st?.status === "answered" ? null : blockedText({ text: qText(id) }, st),
                note: null,
                changeId: change.id,
                questionId: id,
                ruleId: rule.id,
              });
            }
          }
          break;
        }

        case "find_imagery": {
          const term = change.from;
          if (!term) break;
          const graphics = art.elements.filter((e) => e.kind === "graphic");
          if (graphics.length && graphics.every((g) => !g.label)) {
            notes.push(`Imagery was not checked for “${term}”: graphics have no labels yet (needs a vision-capable provider).`);
            break;
          }
          for (const g of graphics) {
            if (!g.label || !new RegExp(`(?<![a-z])${normalize(term)}`, "i").test(normalize(g.label))) continue;
            const id = qid(g.id);
            const opts = [
              { id: "remove", label: "Remove this graphic", value: "Remove graphic" },
              ...(change.to ? [{ id: "replace", label: `Replace with imagery of ${change.to}`, value: `Replace with imagery of ${change.to} (same size and position)` }] : []),
              { id: "keep", label: "Keep it (it does not imply the ingredient)", value: KEEP },
            ];
            const st = ask({ id, type: "missing", ruleId: rule.id, changeId: change.id, text: fill(rule.question ?? "", { ...vars, term, label: g.label }), why: fill(rule.reason, { ...vars, term }), elementIds: [g.id], options: opts, allowFreeText: true, freeTextLabel: "Other direction for the designer" });
            if (st?.status === "answered" && st.value === KEEP) {
              keep[g.id] = "Kept after recipe change (your answer)";
              continue;
            }
            addRow({ id: `${rule.id}:${change.id}:${g.id}`, elementId: g.id, current: `Graphic: ${g.label}`, next: st?.status === "answered" ? st.value ?? st.label : "(direction needed)", reason: fill(rule.reason, { ...vars, term }), source: st?.status === "answered" ? userSrc(id, st) : ruleSrc(rule), confidence: { level: "low", basis: /local image model/.test(g.label) ? "graphic labelled by the local image model" : "graphic described by a vision model" }, blocked: st?.status === "answered" ? null : blockedText({ text: qText(id) }, st), note: null, changeId: change.id, questionId: id, ruleId: rule.id });
          }
          break;
        }

        case "confirm_role": {
          const els = byRole(rule.role!).filter((e) => e.kind === "text");
          if (!els.length) break;
          asked.add(rule.id);
          for (const el of els) {
            const flat = flatElement(el).text;
            const id = `${rule.id}:all:${el.id}`;
            const st = ask({ id, type: "confirm", ruleId: rule.id, changeId: null, text: fill(rule.question ?? "", { ...vars, text: flat }), why: fill(rule.reason, vars), elementIds: [el.id], options: [{ id: "keep", label: "Yes, it is still correct", value: KEEP }], allowFreeText: true, freeTextLabel: "Corrected statement" });
            if (st?.status === "answered" && st.value === KEEP) {
              keep[el.id] = "Re-confirmed after the recipe change (your answer)";
              continue;
            }
            addRow({ id: `${rule.id}:all:${el.id}`, elementId: el.id, current: flat, next: st?.status === "answered" ? st.value ?? st.label : "(confirm or correct)", reason: fill(rule.reason, vars), source: st?.status === "answered" ? userSrc(id, st) : ruleSrc(rule), confidence: level(el, "medium", "rule-inferred"), blocked: st?.status === "answered" ? null : blockedText({ text: qText(id) }, st), note: null, changeId: null, questionId: id, ruleId: rule.id });
          }
          break;
        }

        case "ask_claim": {
          const claim = vocab.dietaryClaims.find((c) => c.id === rule.claim);
          if (!claim) break;
          const pats = claim.patterns.map((p) => new RegExp(p, "i"));
          const existing = art.elements.filter((e) => pats.some((p) => p.test(e.kind === "graphic" ? e.label ?? "" : e.text)));
          const authority = market.dietaryClaimAuthorities[claim.id];
          const id = qid();
          if (existing.length) {
            const st = ask({
              id,
              type: "conflict",
              ruleId: rule.id,
              changeId: change.id,
              text: `The pack already makes a ${claim.label.toLowerCase()} claim (${existing.map((e) => `“${(e.kind === "graphic" ? e.label : flatElement(e).text.split(/(?<=[.!?])\s/)[0])?.slice(0, 60)}”`).join(", ")}) while listing ${change.from}, which is animal-derived. After this change, is the claim valid?`,
              why: `${fill(rule.reason, { ...vars, claim: claim.label })}${authority ? ` ${authority}` : ""}`,
              elementIds: existing.map((e) => e.id),
              options: [
                { id: "valid", label: `Yes, the ${claim.label.toLowerCase()} claim is valid for the new recipe (approved)`, value: KEEP },
                { id: "remove", label: `No, remove the ${claim.label.toLowerCase()} claims`, value: "remove" },
              ],
              allowFreeText: false,
            });
            for (const e of existing) {
              if (st?.status === "answered" && st.value === KEEP) {
                keep[e.id] = `${claim.label} claim confirmed for the new recipe (your answer)`;
                continue;
              }
              addRow({ id: `${rule.id}:${change.id}:${e.id}`, elementId: e.id, current: e.kind === "graphic" ? `Graphic: ${e.label}` : flatElement(e).text, next: st?.status === "answered" ? `Remove the ${claim.label.toLowerCase()} claim${e.kind === "text" ? " wording" : " mark"}` : "(keep or remove, pending confirmation)", reason: `${fill(rule.reason, { ...vars, claim: claim.label })}`, source: st?.status === "answered" ? userSrc(id, st) : ruleSrc(rule), confidence: level(e.kind === "text" ? e : null, "medium", e.kind === "graphic" ? "graphic described by vision model" : "pattern match"), blocked: st?.status === "answered" ? null : blockedText({ text: qText(id) }, st), note: null, changeId: change.id, questionId: id, ruleId: rule.id });
            }
          } else {
            const anchor = byRole("claim").find((e) => e.panelId === principal?.id) ?? byRole("claim")[0] ?? byRole("allergens")[0];
            const st = ask({ id, type: "confirm", ruleId: rule.id, changeId: change.id, text: fill(rule.question ?? "", { ...vars, claim: claim.label }), why: `${fill(rule.reason, { ...vars, claim: claim.label })}${authority ? ` ${authority}` : ""}`, elementIds: anchor ? [anchor.id] : [], options: [{ id: "no", label: "No, do not add a claim", value: KEEP }, ...(anchor ? [{ id: "yes", label: `Yes, add a “${claim.label}” claim next to “${flatElement(anchor).text.slice(0, 40)}”`, value: claim.label }] : [])], allowFreeText: false });
            if (st?.status === "answered" && st.value !== KEEP && anchor)
              addRow({ id: `${rule.id}:${change.id}`, elementId: anchor.id, current: "(no claim)", next: `Add “${claim.label}” claim beside this element, matching its style`, reason: fill(rule.reason, { ...vars, claim: claim.label }), source: userSrc(id, st), confidence: { level: "medium", basis: "confirmed by user" }, blocked: null, note: null, changeId: change.id, questionId: id, ruleId: rule.id });
          }
          break;
        }

        case "locate_copy": {
          const quote = change.from;
          if (!quote) break;
          let best: { el: Element; hit: ReturnType<typeof findFuzzy> } | null = null;
          for (const el of texts) {
            const exact = findExact(el, quote)[0];
            if (exact) {
              best = { el, hit: exact };
              break;
            }
            const f = findFuzzy(el, quote);
            if (f && (!best || f.score > (best.hit?.score ?? 0))) best = { el, hit: f };
          }
          const make = (el: Element, hit: NonNullable<ReturnType<typeof findFuzzy>>, source: Source, conf: { level: Level; basis: string }, questionId: string | null) =>
            addRow({
              id: `${rule.id}:${change.id}`,
              elementId: el.id,
              current: hit.text,
              next: change.kind === "copy_replace" && change.to ? change.to : "(remove this line)",
              rect: rectFor(el, hit.start, hit.end),
              line: lineOf(el, hit.start),
              reason: change.kind === "copy_replace" ? `Email replaces this line with new copy.` : fill(rule.reason, vars),
              source,
              confidence: conf,
              blocked: null,
              note: change.kind === "copy_remove" ? "Leave the space for the replacement copy if one is placed here; otherwise reflow." : null,
              changeId: change.id,
              questionId,
              ruleId: rule.id,
            });
          if (best?.hit?.exact) make(best.el, best.hit, emailSrc(change), level(best.el, "high", "exact text match"), null);
          else if (best?.hit && best.hit.score >= cfg.app.matching.fuzzyThreshold) {
            const id = qid("fuzzy");
            const st = ask({ id, type: "conflict", ruleId: rule.id, changeId: change.id, text: fill(rule.conflictQuestion ?? "", { ...vars, quote, text: best.hit.text }), why: `Text similarity ${Math.round(best.hit.score * 100)}%. The email and the artwork do not match exactly.`, elementIds: [best.el.id], options: [{ id: "yes", label: "Yes, that is the line", value: "yes" }], allowFreeText: false, ...elementOptions("") });
            if (st?.status === "answered" && st.optionId === "yes") make(best.el, best.hit, userSrc(id, st), level(best.el, "medium", `fuzzy match (${Math.round(best.hit.score * 100)}%)`), id);
            else if (st?.status === "answered" && st.elementId) {
              const el = art.elements.find((e) => e.id === st.elementId)!;
              make(el, { start: 0, end: flatElement(el).text.length, score: 1, exact: false, text: flatElement(el).text }, userSrc(id, st), { level: "medium", basis: "element chosen by user" }, id);
            } else if (!st || st.status === "skipped") make(best.el, best.hit, emailSrc(change), level(best.el, "low", `fuzzy match (${Math.round(best.hit.score * 100)}%)`), id), (rows[rows.length - 1].blocked = blockedText({ text: qText(id) }, st));
          } else {
            const id = qid("notfound");
            const st = ask({ id, type: "conflict", ruleId: rule.id, changeId: change.id, text: fill(rule.notFoundQuestion ?? "", { ...vars, quote }), why: "No line on the artwork is close to the quoted text.", elementIds: [], options: [{ id: "absent", label: "It is not on this pack; nothing to remove", value: null }], allowFreeText: false, ...elementOptions("") });
            if (st?.status === "answered" && st.elementId) {
              const el = art.elements.find((e) => e.id === st.elementId)!;
              make(el, { start: 0, end: flatElement(el).text.length, score: 1, exact: false, text: flatElement(el).text }, userSrc(id, st), { level: "medium", basis: "element chosen by user" }, id);
            }
          }
          break;
        }

        case "place_copy": {
          if (change.kind !== "copy_add" || !change.to) break;
          const removal = rows.find((r) => r.ruleId === "copy.remove" && changes.find((c) => c.id === r.changeId)?.kind === "copy_remove");
          const id = qid();
          const opts = removal ? [{ id: "same", label: `Same position as the removed line “${removal.current.slice(0, 50)}”`, value: removal.elementId }] : [];
          const st = ask({ id, type: "missing", ruleId: rule.id, changeId: change.id, text: fill(rule.question ?? "", vars), why: "The email gives new copy but not where it goes.", elementIds: removal ? [removal.elementId] : [], options: opts, allowFreeText: false, ...elementOptions("") });
          const targetId = st?.status === "answered" ? st.elementId ?? st.value : removal?.elementId;
          const el = art.elements.find((e) => e.id === targetId);
          if (!el) break;
          if (removal && removal.elementId === el.id) {
            const removedChange = changes.find((c) => c.id === removal.changeId)!;
            removal.next = change.to;
            removal.element = "Marketing copy (replaced)";
            removal.reason = `Email removes this line and supplies replacement copy; the new line goes in the same position and type style.`;
            removal.source = st?.status === "answered" ? { ...userSrc(id, st), text: `Email: “${removedChange.quote}”; “${change.quote}” · ${userSrc(id, st).text}` } : { type: "email", quote: change.quote, text: `Email: “${removedChange.quote}”; “${change.quote}”` };
            removal.blocked = st?.status === "answered" ? null : blockedText({ text: qText(id) }, st);
            removal.questionId = id;
            removal.note = null;
            if (!st || st.status !== "answered") removal.confidence = { level: "medium", basis: "position proposed: same as removed line" };
            break;
          }
          addRow({
            id: `${rule.id}:${change.id}`,
            elementId: el.id,
            elementLabel: "New copy",
            current: removal && removal.elementId === el.id ? removal.current : "(new)",
            next: change.to,
            rect: removal && removal.elementId === el.id ? removal.highlight : el.bbox,
            reason: fill(rule.reason, vars) + (removal && removal.elementId === el.id ? " Placed where the removed line was, in the same type style." : ""),
            source: st?.status === "answered" ? userSrc(id, st) : emailSrc(change),
            confidence: st?.status === "answered" ? { level: "high", basis: "position confirmed by user" } : { level: "medium", basis: "position proposed (same as removed line)" },
            blocked: st?.status === "answered" ? null : blockedText({ text: qText(id) }, st),
            note: null,
            changeId: change.id,
            questionId: id,
            ruleId: rule.id,
          });
          break;
        }

        case "placeholder": {
          const target = normalize(change.target);
          let els = art.elements.filter((e) => normalize(roleLabel(e.role)).includes(target) || target.includes(normalize(e.role)) || target.includes(normalize(roleLabel(e.role))));
          if (!els.length) els = texts.filter((e) => findTerm(e, change.target).length);
          if (!els.length) {
            const id = qid();
            const st = ask({ id, type: "missing", ruleId: rule.id, changeId: change.id, text: `Which element is the ${change.target}?`, why: "It must keep its space while the new content is pending.", elementIds: [], options: [], allowFreeText: false, ...elementOptions("") });
            const picked = st?.status === "answered" ? art.elements.find((e) => e.id === st.elementId) : undefined;
            if (picked) els = [picked];
          }
          const specField = el0IsBarcode(els[0]) ? specValue(spec, "barcode") : null;
          for (const el of els) {
            const w = (el.bbox[2] - el.bbox[0]) * art.mmPerUnit, h = (el.bbox[3] - el.bbox[1]) * art.mmPerUnit;
            const current = el.kind === "barcode" ? (el.barcodeValue ? `Barcode ${el.barcodeValue}` : specField ? `Barcode ${specField.value} (value from specification ${specField.cell})` : "Barcode (number not readable on artwork)") : flatElement(el).text;
            addRow({ id: `${rule.id}:${change.id}:${el.id}`, elementId: el.id, current, next: fill(rule.newValue ?? "", { ...vars, w: w.toFixed(1), h: h.toFixed(1), target: change.target }), reason: fill(rule.reason, { ...vars, target: change.target }), source: emailSrc(change), confidence: el.kind === "barcode" ? { level: "high", basis: "barcode detected from bar geometry" } : level(el, "medium", "text match"), blocked: null, note: "Update in a later version when the value arrives.", changeId: change.id, questionId: null, ruleId: rule.id });
          }
          break;
        }

        case "update_element": {
          const els = texts.filter((e) => normalize(roleLabel(e.role)).includes(normalize(change.target)) || findTerm(e, change.target).length);
          const id = qid();
          let el: Element | undefined = els[0];
          let source = emailSrc(change);
          if (!el || els.length > 1) {
            const st = ask({ id, type: "missing", ruleId: rule.id, changeId: change.id, text: fill(rule.question ?? "", vars), why: "The email names the element but not where it is.", elementIds: els.map((e) => e.id), options: els.slice(0, 4).map((e) => ({ id: e.id, label: flatElement(e).text.slice(0, 60), value: e.id })), allowFreeText: false, ...elementOptions("") });
            el = st?.status === "answered" ? art.elements.find((e) => e.id === (st.elementId ?? st.value)) : undefined;
            if (st?.status === "answered") source = userSrc(id, st);
          }
          if (!el || !change.to) break;
          addRow({ id: `${rule.id}:${change.id}`, elementId: el.id, current: flatElement(el).text, next: change.to, reason: fill(rule.reason, vars), source, confidence: level(el, "medium", "text match"), blocked: null, note: null, changeId: change.id, questionId: null, ruleId: rule.id });
          break;
        }
      }
    }
  }

  for (const [elId, edits] of ingredientEdits) {
    const el = art.elements.find((e) => e.id === elId)!;
    const flat = flatElement(el).text;
    const prefixRe = new RegExp(vocab.ingredientListPrefix, "i");
    const pm = flat.match(prefixRe);
    const prefix = pm ? flat.slice(0, pm.index! + pm[0].length) : "";
    const body = pm ? flat.slice(pm.index! + pm[0].length) : flat;
    let items: Item[] = splitTopLevel(body).map((text) => ({ text }));
    for (const e of edits) items = e.apply(items);
    const next = `${prefix}${items.map((i) => i.text).join(", ")}`;
    const blocked = edits.map((e) => e.blocked).filter(Boolean).join(" ");
    const quotes = edits.filter((e) => e.source.type === "email").map((e) => `“${e.source.quote}”`);
    const users = edits.filter((e) => e.source.type === "user").map((e) => e.source.text);
    addRow({
      id: `ingredients:${elId}`,
      elementId: elId,
      current: flat,
      next,
      reason: edits.map((e) => fill(e.rule.reason, { summary: e.change.summary, to: e.change.to, from: e.change.from })).join(" "),
      source: { type: users.length ? "user" : "email", quote: edits.find((e) => e.source.quote)?.source.quote, text: [...(quotes.length ? [`Email: ${quotes.join("; ")}`] : []), ...users].join(" · ") },
      confidence: level(el, "high", "exact match in ingredient list"),
      blocked: blocked || null,
      note: "Ingredients stay in descending order by weight; positions were only moved where percentages are declared.",
      changeId: edits[0].change.id,
      questionId: edits.find((e) => e.questionId)?.questionId ?? null,
      ruleId: edits.map((e) => e.rule.id).join(","),
    });
  }

  if (spec) {
    const touched = new Set(rows.map((r) => r.elementId));
    for (const f of spec.fields) {
      if (f.value.length < 20 || f.value.length > 1200 || /^\d[\d\s.,%a-z]*$/i.test(f.value)) continue;
      let best: { el: Element; score: number } | null = null;
      for (const el of texts) {
        const s = similarity(flatElement(el).text, f.value);
        if (!best || s > best.score) best = { el, score: s };
      }
      if (!best || best.score < 0.6 || best.score >= 0.985) continue;
      const a = normalize(flatElement(best.el).text).split(" "), b = normalize(f.value).split(" ");
      const onlyArt = a.filter((w) => !b.includes(w)), onlySpec = b.filter((w) => !a.includes(w));
      if (!onlyArt.length && !onlySpec.length) continue;
      const id = `spec:${f.id}`;
      const st = ask({
        id,
        type: "conflict",
        ruleId: "spec.crosscheck",
        changeId: null,
        text: `The specification (${f.field}, cell ${f.cell}) and the artwork differ. Which is right for the current pack?`,
        why: `Artwork only: ${onlyArt.slice(0, 12).join(" ") || "—"}. Specification only: ${onlySpec.slice(0, 12).join(" ") || "—"}.${f.note ? ` Spec note: ${f.note}` : ""}`,
        elementIds: [best.el.id],
        options: [
          { id: "art", label: "The artwork is right (specification is out of date)", value: KEEP },
          { id: "spec", label: "The specification is right; correct the artwork", value: f.value },
        ],
        allowFreeText: false,
      });
      if (st?.status === "answered" && st.optionId === "spec" && !touched.has(best.el.id))
        addRow({ id, elementId: best.el.id, current: flatElement(best.el).text, next: f.value, reason: `Artwork does not match the product specification (${f.field}).`, source: userSrc(id, st), confidence: level(best.el, "medium", `specification match (${Math.round(best.score * 100)}%)`), blocked: null, note: null, changeId: null, questionId: id, ruleId: "spec.crosscheck" });
      else if (st?.status === "answered" && st.optionId === "spec") {
        const r = rows.find((x) => x.elementId === best!.el.id);
        if (r) r.note = `${r.note ?? ""} Specification says: “${f.value}”. Reconcile before release.`.trim();
      }
    }
  }

  return { questions, rows, keep, notes };
}

function substituteMoney(current: string, answer: string, market: MarketConfig) {
  const sym = market.currency.symbols.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const a = answer.trim().match(new RegExp(`^(?:${sym})?\\s*(\\d+(?:[.,]\\d+)?)\\s*$`));
  const re = new RegExp(`((?:${sym})\\s*)(\\d+(?:[.,]\\d+)?)`);
  if (!a || !re.test(current)) return answer;
  const decimals = current.match(re)![2].split(/[.,]/)[1]?.length ?? 0;
  return current.replace(re, (_, p) => `${p}${Number(a[1].replace(",", ".")).toFixed(decimals)}`);
}

function el0IsBarcode(el: Element | undefined) {
  return el?.kind === "barcode";
}

function reorder(items: Item[], quidRe: RegExp): Item[] {
  const pct = (i: Item) => {
    const m = i.text.match(quidRe);
    return m ? Number(m[1]) : null;
  };
  const declared = items.map((it, i) => ({ it, i, p: pct(it) })).filter((x) => x.p !== null);
  const sorted = [...declared].sort((a, b) => b.p! - a.p! || a.i - b.i);
  if (sorted.every((x, k) => x.i === declared[k].i)) return items;
  const out = [...items];
  declared.forEach((slot, k) => (out[slot.i] = sorted[k].it));
  return out;
}
