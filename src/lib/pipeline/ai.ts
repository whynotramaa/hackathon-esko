import { config } from "../config";
import { callJson } from "../llm";
import { ElementLabels, ExtractedChanges, GraphicLabels, ReviewSuggestions, type Artwork, type Change, type Row } from "../types";
import { cropPng } from "../artwork/ingest";
import { inEmail, verifyQuote } from "./text";
import { panelOf, roleLabel } from "./roles";

const fill = (t: string, vars: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);

export async function extractChanges(email: string, force = false) {
  const { prompts, vocabulary } = config();
  const kinds = vocabulary.changeKinds.map((k) => `- ${k.id}: ${k.description}`).join("\n");
  const kindIds = new Set(vocabulary.changeKinds.map((k) => k.id));
  const res = await callJson({
    task: "extractChanges",
    schema: ExtractedChanges,
    system: prompts.extractChanges.system,
    user: fill(prompts.extractChanges.user, { kinds, email }),
    force,
    validate: (d) => {
      const bad = d.changes.filter((c) => !verifyQuote(email, c.quote));
      if (bad.length) return `These quotes are not verbatim substrings of the email: ${bad.map((b) => JSON.stringify(b.quote)).join(", ")}`;
      const kindsBad = d.changes.filter((c) => !kindIds.has(c.kind));
      if (kindsBad.length) return `Unknown kinds: ${kindsBad.map((k) => k.kind).join(", ")}`;
      if (!d.changes.length) return "No changes were returned.";
      return null;
    },
  });
  const changes: Change[] = res.data.changes.map((c, i) => {
    const v = verifyQuote(email, c.quote);
    return {
      id: `c${i + 1}`,
      kind: c.kind,
      target: c.target,
      from: c.from && inEmail(email, c.from) ? c.from : null,
      to: c.to && inEmail(email, c.to) ? c.to : null,
      quote: v?.exact ?? c.quote,
      summary: c.summary,
      source: "email" as const,
      sentence: v?.sentence,
      quoteVerified: !!v,
    };
  });
  return { changes, meta: { provider: res.provider, model: res.model, cached: res.cached } };
}

export async function classifyElements(art: Artwork, force = false) {
  const { prompts, vocabulary, app } = config();
  const pending = art.elements.filter((e) => e.kind === "text" && e.roleSource === "none");
  if (!pending.length) return { labels: [] as { id: string; role: string }[], meta: null };
  const roles = vocabulary.roles.map((r) => `- ${r.id}: ${r.label}`).join("\n");
  const ids = new Set(pending.map((e) => e.id));
  const roleIds = new Set(vocabulary.roles.map((r) => r.id));
  const all: { id: string; role: string }[] = [];
  let meta: { provider: string; model: string; cached: boolean } | null = null;
  for (let i = 0; i < pending.length; i += app.llm.maxElementsPerClassifyCall) {
    const chunk = pending.slice(i, i + app.llm.maxElementsPerClassifyCall);
    const blocks = chunk.map((e) => `${e.id} | ${panelOf(art, e)?.name ?? "-"} | ${e.text.replace(/\s+/g, " ").slice(0, 200)}`).join("\n");
    const res = await callJson({
      task: "classifyElements",
      schema: ElementLabels,
      system: prompts.classifyElements.system,
      user: fill(prompts.classifyElements.user, { roles, blocks }),
      force,
      validate: (d) => {
        const unknown = d.labels.filter((l) => !ids.has(l.id) || !roleIds.has(l.role));
        return unknown.length > chunk.length / 2 ? `Most ids or roles are not from the lists given: ${unknown.slice(0, 5).map((u) => `${u.id}:${u.role}`).join(", ")}` : null;
      },
    });
    all.push(...res.data.labels.filter((l) => ids.has(l.id) && roleIds.has(l.role)));
    meta = { provider: res.provider, model: res.model, cached: res.cached };
  }
  return { labels: all, meta };
}

export async function labelGraphics(art: Artwork, bytes: Uint8Array, force = false) {
  const { prompts } = config();
  const graphics = art.elements.filter((e) => e.kind === "graphic");
  if (!graphics.length) return { labels: [] as { id: string; label: string }[], meta: null };
  const images = graphics.map((g) => ({ id: g.id, png: cropPng(bytes, art.mime, g.bbox, 96) }));
  const ids = new Set(graphics.map((g) => g.id));
  const res = await callJson({
    task: "labelGraphics",
    schema: GraphicLabels,
    system: prompts.labelGraphics.system,
    user: fill(prompts.labelGraphics.user, { count: String(graphics.length), ids: graphics.map((g) => g.id).join(", ") }),
    images,
    force,
    validate: (d) => (d.labels.filter((l) => ids.has(l.id)).length < graphics.length / 2 ? "Labels must use the image ids given, one per image." : null),
  });
  return { labels: res.data.labels.filter((l) => ids.has(l.id)), meta: { provider: res.provider, model: res.model, cached: res.cached } };
}

export async function reviewBrief(art: Artwork, changes: Change[], rows: Row[], force = false) {
  const { prompts } = config();
  const ids = new Set([...art.elements.map((e) => e.id)]);
  const res = await callJson({
    task: "reviewBrief",
    schema: ReviewSuggestions,
    system: prompts.reviewBrief.system,
    user: fill(prompts.reviewBrief.user, {
      changes: changes.map((c) => `- ${c.summary}`).join("\n"),
      rowElements: [...new Set(rows.map((r) => r.elementId))].join(", "),
      elements: art.elements.map((e) => `${e.id} | ${roleLabel(e.role)} | ${panelOf(art, e)?.name ?? "-"} | ${(e.kind === "graphic" ? `[graphic] ${e.label ?? ""}` : e.text).replace(/\s+/g, " ").slice(0, 160)}`).join("\n"),
    }),
    force,
    validate: (d) => {
      const bad = d.suggestions.filter((s) => !ids.has(s.elementId));
      return bad.length ? `Unknown element ids: ${bad.map((b) => b.elementId).join(", ")}. Use only ids from the list.` : null;
    },
  });
  const inBrief = new Set(rows.map((r) => r.elementId));
  return { suggestions: res.data.suggestions.filter((s) => ids.has(s.elementId) && !inBrief.has(s.elementId)).slice(0, 8), meta: { provider: res.provider, model: res.model, cached: res.cached } };
}

