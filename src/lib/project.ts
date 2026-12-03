import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { join, extname } from "node:path";
import { and, asc, desc, eq } from "drizzle-orm";
import { config, marketConfig } from "./config";
import { dataDir, db, exportsTable, projects, rowDecisions, rowHistory } from "./db";
import { ingestArtwork, layoutElements, renderPng, guessPanelNames, cropPng } from "./artwork/ingest";
import { labelGraphicsLocally } from "./artwork/vision-local";
import { LlmUnavailable } from "./llm";
import { applyModelRoles, applyPatternRoles, elementName, location, panelOf, roleLabel } from "./pipeline/roles";
import { runEngine } from "./pipeline/engine";
import { classifyElements, extractChanges, labelGraphics, reviewBrief } from "./pipeline/ai";
import { parseSpec, type Spec } from "./pipeline/spec";
import { verifyQuote, sentences } from "./pipeline/text";
import { Answer, Artwork, Change, Panel, Row, Suggestion, type BriefRow, type Decision } from "./types";

export type Analysis = {
  roleLabels: { id: string; role: string }[];
  graphicLabels: { id: string; label: string }[];
  errors: string[];
  log: string[];
  ranFor: string | null;
};

const now = () => new Date().toISOString();
export const projectDir = (id: string) => join(dataDir(), "projects", id);

export async function listProjects() {
  const rows = await db.select({ id: projects.id, name: projects.name, market: projects.market, updatedAt: projects.updatedAt, createdAt: projects.createdAt, artworkJson: projects.artworkJson, changesConfirmed: projects.changesConfirmed }).from(projects).orderBy(desc(projects.updatedAt)).all();
  const versions = await db.select({ projectId: exportsTable.projectId, version: exportsTable.version }).from(exportsTable).all();
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    market: r.market,
    updatedAt: r.updatedAt,
    createdAt: r.createdAt,
    artwork: r.artworkJson ? (JSON.parse(r.artworkJson) as Artwork).fileName : null,
    versions: versions.filter((v) => v.projectId === r.id).length,
  }));
}

export async function createProject(name: string, market?: string) {
  const id = randomUUID();
  const m = market && config().markets[market] ? market : config().app.market;
  await db.insert(projects).values({ id, name: name.trim() || "Untitled brief", market: m, createdAt: now(), updatedAt: now() });
  mkdirSync(projectDir(id), { recursive: true });
  return id;
}

export async function deleteProject(id: string) {
  await db.delete(projects).where(eq(projects.id, id));
  await db.delete(rowDecisions).where(eq(rowDecisions.projectId, id));
  await db.delete(rowHistory).where(eq(rowHistory.projectId, id));
  await db.delete(exportsTable).where(eq(exportsTable.projectId, id));
  rmSync(projectDir(id), { recursive: true, force: true });
}

async function load(id: string) {
  const r = await db.select().from(projects).where(eq(projects.id, id)).get();
  if (!r) throw new NotFound("Project not found");
  return {
    ...r,
    artwork: r.artworkJson ? Artwork.parse(JSON.parse(r.artworkJson)) : null,
    spec: r.specJson ? (JSON.parse(r.specJson) as Spec) : null,
    changes: Change.array().parse(JSON.parse(r.changesJson)),
    answers: Answer.array().parse(JSON.parse(r.answersJson)),
    extraRows: Row.array().parse(JSON.parse(r.extraRowsJson)),
    suggestions: Suggestion.array().parse(JSON.parse(r.suggestionsJson)),
    analysis: { roleLabels: [], graphicLabels: [], errors: [], log: [], ranFor: null, ...JSON.parse(r.analysisJson) } as Analysis,
  };
}
export type Project = Awaited<ReturnType<typeof load>>;
export class NotFound extends Error {}

async function save(id: string, patch: Partial<typeof projects.$inferInsert>) {
  await db.update(projects).set({ ...patch, updatedAt: now() }).where(eq(projects.id, id));
}

export function artworkBytes(p: { id: string; artworkFile: string | null }) {
  if (!p.artworkFile) throw new NotFound("No artwork uploaded");
  return new Uint8Array(readFileSync(join(projectDir(p.id), p.artworkFile)));
}

export function previewPath(id: string) {
  return join(projectDir(id), "preview.png");
}

function enrich(art: Artwork, analysis: Analysis): Artwork {
  let elements = applyPatternRoles(art.elements);
  elements = applyModelRoles(elements, analysis.roleLabels);
  const labels = new Map(analysis.graphicLabels.map((l) => [l.id, l.label]));
  elements = elements.map((e) => (e.kind === "graphic" && labels.has(e.id) ? { ...e, label: labels.get(e.id) } : e));
  return { ...art, elements };
}

export async function setInputs(id: string, input: { artwork?: { bytes: Uint8Array; name: string; mime: string }; email?: string; spec?: { bytes: Uint8Array; name: string } | null; name?: string; market?: string }) {
  const p = await load(id);
  const patch: Partial<typeof projects.$inferInsert> = {};
  if (input.name !== undefined) patch.name = input.name.trim() || p.name;
  if (input.market && config().markets[input.market]) patch.market = input.market;
  if (input.email !== undefined && input.email !== p.email) {
    patch.email = input.email;
    patch.changesJson = "[]";
    patch.changesConfirmed = 0;
  }
  if (input.artwork) {
    const ext = extname(input.artwork.name).toLowerCase() || ".bin";
    const file = `artwork${ext}`;
    mkdirSync(projectDir(id), { recursive: true });
    writeFileSync(join(projectDir(id), file), input.artwork.bytes);
    const art = await ingestArtwork(input.artwork.bytes, input.artwork.name, input.artwork.mime);
    writeFileSync(previewPath(id), renderPng(input.artwork.bytes, art.mime, config().app.render.dpi));
    patch.artworkFile = file;
    patch.artworkJson = JSON.stringify(art);
    patch.analysisJson = "{}";
    patch.suggestionsJson = "[]";
    patch.extraRowsJson = "[]";
  }
  if (input.spec !== undefined) patch.specJson = input.spec ? JSON.stringify(await parseSpec(input.spec.bytes, input.spec.name)) : null;
  await save(id, patch);
}

export async function understand(id: string, force = false) {
  const p = await load(id);
  if (!p.email.trim()) throw new Error("Paste the change email first.");
  const { changes, meta } = await extractChanges(p.email, force);
  await save(id, { changesJson: JSON.stringify(changes), changesConfirmed: 0 });
  return { changes, meta };
}

export async function saveChanges(id: string, changes: Change[], confirmed: boolean) {
  const p = await load(id);
  const kinds = new Set(config().vocabulary.changeKinds.map((k) => k.id));
  const cleaned = changes.map((c, i) => {
    const v = c.source === "email" ? verifyQuote(p.email, c.quote) : null;
    if (!kinds.has(c.kind)) throw new Error(`Unknown change kind "${c.kind}"`);
    return { ...c, id: c.id || `u${i + 1}`, quoteVerified: c.source === "user" ? true : !!v, sentence: v?.sentence ?? c.sentence };
  });
  if (confirmed && cleaned.some((c) => !c.quoteVerified)) throw new Error("Every change taken from the email must quote it word for word. Fix or remove the highlighted changes.");
  await save(id, { changesJson: JSON.stringify(cleaned), changesConfirmed: confirmed ? 1 : 0 });
}

export async function analyze(id: string, force = false) {
  const p = await load(id);
  if (!p.artwork) throw new Error("Upload the artwork first.");
  const art = enrich(p.artwork, { roleLabels: [], graphicLabels: [], errors: [], log: [], ranFor: null });
  const analysis: Analysis = { roleLabels: [], graphicLabels: [], errors: [], log: [], ranFor: p.artwork.sha256 };
  try {
    const r = await classifyElements(art, force);
    analysis.roleLabels = r.labels;
    if (r.meta) analysis.log.push(`Element roles: ${r.meta.cached ? "cached" : `${r.meta.provider}/${r.meta.model}`}`);
  } catch (e) {
    if (e instanceof LlmUnavailable && e.attempts.every((a) => a.endsWith("not connected"))) analysis.log.push("Element roles: keyword rules from vocabulary.json (no AI provider connected)");
    else analysis.errors.push(`Element roles could not be classified by AI (${(e as Error).message}). Keyword rules were used instead.`);
  }
  try {
    const r = await labelGraphics(art, artworkBytes(p), force);
    analysis.graphicLabels = r.labels;
    if (r.meta) analysis.log.push(`Graphics: ${r.meta.cached ? "cached" : `${r.meta.provider}/${r.meta.model}`}`);
  } catch (e) {
    const why = (e as Error).message;
    try {
      const graphics = art.elements.filter((el) => el.kind === "graphic");
      const terms = p.changes.map((c) => c.from).filter((t): t is string => !!t && t.length < 40 && !/\d/.test(t));
      const local = await labelGraphicsLocally(graphics.map((g) => ({ id: g.id, png: cropPng(artworkBytes(p), art.mime, g.bbox, 150) })), terms);
      analysis.graphicLabels = local.map((l) => ({ id: l.id, label: `${l.label} (local image model, ${Math.round(l.score * 100)}%)` }));
      analysis.log.push(`Graphics: labelled on this computer with ${config().app.graphics.local.model}, because no AI provider could take images (${why.slice(0, 120)})`);
    } catch (le) {
      analysis.errors.push(`Graphics could not be described (${why}). The local image model also failed: ${(le as Error).message}. Imagery checks were skipped.`);
    }
  }
  await save(id, { analysisJson: JSON.stringify(analysis) });
  return analysis;
}

export async function savePanels(id: string, panels: Panel[], confirmed: boolean) {
  const p = await load(id);
  if (!p.artwork) throw new Error("Upload the artwork first.");
  const changedGeometry = JSON.stringify(panels.map((x) => x.bbox)) !== JSON.stringify(p.artwork.panels.map((x) => x.bbox));
  let elements = p.artwork.elements;
  let analysisJson: string | undefined;
  if (changedGeometry) {
    elements = layoutElements(p.artwork.raw, panels, p.artwork.mmPerUnit);
    analysisJson = "{}";
  }
  const art: Artwork = { ...p.artwork, panels, elements, panelsConfirmed: confirmed };
  await save(id, { artworkJson: JSON.stringify(art), ...(analysisJson ? { analysisJson } : {}) });
  return { relaid: changedGeometry };
}

export function suggestPanelNames(art: Artwork, panels: Panel[]) {
  const elements = layoutElements(art.raw, panels, art.mmPerUnit);
  return guessPanelNames(panels, elements, art.mmPerUnit);
}

export async function setAnswer(id: string, a: Omit<Answer, "at"> | { questionId: string; clear: true }) {
  const p = await load(id);
  const rest = p.answers.filter((x) => x.questionId !== a.questionId);
  const next = "clear" in a ? rest : [...rest, { ...a, at: now() }];
  await save(id, { answersJson: JSON.stringify(next) });
}

async function decisions(id: string) {
  const ds = await db.select().from(rowDecisions).where(eq(rowDecisions.projectId, id)).all();
  const hs = await db.select().from(rowHistory).where(eq(rowHistory.projectId, id)).orderBy(asc(rowHistory.id)).all();
  return { ds, hs };
}

export async function decide(id: string, rowId: string, status: Decision["status"], next: string | null, comment: string | null) {
  const b = await brief(id);
  const row = b.rows.find((r) => r.id === rowId);
  if (!row) throw new NotFound("Row not found");
  if (status === "accepted" && row.blocked) throw new Error("This row is blocked. Answer its question, edit the value, or reject it.");
  if (status === "edited" && !next?.trim()) throw new Error("Enter the new value.");
  const value = status === "edited" ? next!.trim() : null;
  await db
    .insert(rowDecisions)
    .values({ projectId: id, rowId, status, next: value, comment, basedOn: row.next, updatedAt: now() })
    .onConflictDoUpdate({ target: [rowDecisions.projectId, rowDecisions.rowId], set: { status, next: value, comment, basedOn: row.next, updatedAt: now() } });
  await db.insert(rowHistory).values({ projectId: id, rowId, at: now(), status, next: value, comment });
  await save(id, {});
}

export async function brief(id: string) {
  const p = await load(id);
  if (!p.artwork) throw new Error("Upload the artwork first.");
  const art = enrich(p.artwork, p.analysis);
  const market = marketConfig(p.market);
  const changes = p.changesConfirmed ? p.changes : [];
  const out = runEngine({ art, market, email: p.email, changes, answers: p.answers, spec: p.spec });
  const extra = p.extraRows.filter((r) => art.elements.some((e) => e.id === r.elementId));
  const rows = [...out.rows, ...extra];
  const { ds, hs } = await decisions(id);
  const order = new Map(changes.map((c, i) => [c.id, i]));
  const briefRows: BriefRow[] = rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (order.get(a.r.changeId ?? "") ?? 99) - (order.get(b.r.changeId ?? "") ?? 99) || a.i - b.i)
    .map(({ r }) => {
      const d = ds.find((x) => x.rowId === r.id);
      const history = hs.filter((h) => h.rowId === r.id).map((h) => ({ at: h.at, status: h.status, next: h.next, comment: h.comment }));
      let status = (d?.status ?? "pending") as Decision["status"];
      let comment = d?.comment ?? null;
      if (d && d.status !== "edited" && d.basedOn !== null && d.basedOn !== r.next) {
        status = "pending";
        comment = "The proposed value changed after you decided; review it again.";
      }
      const finalNext = status === "edited" && d?.next ? d.next : r.next;
      return { ...r, blocked: status === "edited" || status === "rejected" ? null : r.blocked, status, finalNext, history, comment };
    });

  const touched = new Set(rows.map((r) => r.elementId));
  const doNotChange = art.elements
    .filter((e) => !touched.has(e.id))
    .map((e) => ({
      elementId: e.id,
      element: elementName(e),
      role: roleLabel(e.role),
      panel: panelOf(art, e)?.name ?? "Artwork",
      text: e.kind === "graphic" ? e.label ?? "Graphic" : e.kind === "barcode" ? `Barcode ${e.barcodeValue ?? ""}`.trim() : e.text.replace(/\s*\n\s*/g, " "),
      location: location(art, e, e.bbox),
      bbox: e.bbox,
      note: out.keep[e.id] ?? null,
    }));

  const answers = new Map(p.answers.map((a) => [a.questionId, a]));
  const questions = out.questions.map((q, i) => ({ ...q, number: i + 1, answer: answers.get(q.id) ?? null }));
  const counts = {
    total: briefRows.length,
    pending: briefRows.filter((r) => r.status === "pending").length,
    accepted: briefRows.filter((r) => r.status === "accepted").length,
    edited: briefRows.filter((r) => r.status === "edited").length,
    rejected: briefRows.filter((r) => r.status === "rejected").length,
    blocked: briefRows.filter((r) => r.blocked).length,
    openQuestions: questions.filter((q) => !q.answer).length,
  };
  const blockers: string[] = [];
  if (!p.changesConfirmed) blockers.push("Confirm the changes taken from the email.");
  if (counts.pending) blockers.push(`${counts.pending} row${counts.pending > 1 ? "s are" : " is"} still pending.`);
  if (counts.blocked) blockers.push(`${counts.blocked} row${counts.blocked > 1 ? "s are" : " is"} blocked by an unanswered or skipped question.`);
  const versions = await db.select().from(exportsTable).where(eq(exportsTable.projectId, id)).orderBy(desc(exportsTable.version)).all();
  return {
    project: { id: p.id, name: p.name, market: p.market, marketName: market.name, email: p.email, updatedAt: p.updatedAt },
    artwork: art,
    changes: p.changes,
    changesConfirmed: !!p.changesConfirmed,
    rows: briefRows,
    questions,
    doNotChange,
    notes: [...out.notes, ...p.analysis.errors],
    analysisLog: p.analysis.log,
    analysed: p.analysis.ranFor === p.artwork.sha256,
    suggestions: p.suggestions,
    spec: p.spec,
    counts,
    blockers,
    canFinalize: blockers.length === 0 && briefRows.length > 0,
    versions: versions.map((v) => ({ version: v.version, createdAt: v.createdAt, note: v.note, diff: JSON.parse(v.diffJson) as VersionDiff })),
    emailSentences: sentences(p.email),
  };
}
export type Brief = Awaited<ReturnType<typeof brief>>;

export async function overview(id: string) {
  const p = await load(id);
  return {
    project: { id: p.id, name: p.name, market: p.market, email: p.email, updatedAt: p.updatedAt },
    artwork: p.artwork ? enrich(p.artwork, p.analysis) : null,
    hasPreview: existsSync(previewPath(id)),
    spec: p.spec,
    changes: p.changes,
    changesConfirmed: !!p.changesConfirmed,
    emailSentences: sentences(p.email),
    analysed: !!p.artwork && p.analysis.ranFor === p.artwork.sha256,
    analysis: p.analysis,
    kinds: config().vocabulary.changeKinds.map((k) => ({ id: k.id, description: k.description })),
    panelNames: config().app.panels.names,
  };
}

export async function runReview(id: string, force = false) {
  const b = await brief(id);
  const p = await load(id);
  const { suggestions } = await reviewBrief(b.artwork, b.changes.filter(() => b.changesConfirmed), b.rows, force);
  const list: Suggestion[] = suggestions.map((s, i) => ({ id: `r${i + 1}`, elementId: s.elementId, reason: s.reason, status: "open" }));
  const prev = new Map(p.suggestions.map((s) => [s.elementId, s.status]));
  await save(id, { suggestionsJson: JSON.stringify(list.map((s) => ({ ...s, status: prev.get(s.elementId) ?? s.status }))) });
  return list;
}

export async function resolveSuggestion(id: string, sid: string, action: "add" | "dismiss") {
  const p = await load(id);
  const s = p.suggestions.find((x) => x.id === sid);
  if (!s || !p.artwork) throw new NotFound("Suggestion not found");
  const art = enrich(p.artwork, p.analysis);
  const el = art.elements.find((e) => e.id === s.elementId);
  if (!el) throw new NotFound("Element not found");
  const extra = [...p.extraRows];
  if (action === "add" && !extra.some((r) => r.elementId === el.id)) {
    extra.push({
      id: `review:${el.id}`,
      elementId: el.id,
      element: elementName(el),
      current: el.kind === "graphic" ? `Graphic: ${el.label ?? ""}` : el.text.replace(/\s*\n\s*/g, " "),
      next: "(check and update; value to be confirmed by the brand team)",
      location: location(art, el, el.bbox),
      highlight: el.bbox,
      reason: s.reason,
      source: { type: "review", text: "AI review suggestion, added by you" },
      confidence: { level: "low", basis: "AI review suggestion" },
      blocked: null,
      note: null,
      changeId: null,
      questionId: null,
      ruleId: null,
    });
  }
  const suggestions = p.suggestions.map((x) => (x.id === sid ? { ...x, status: action === "add" ? ("added" as const) : ("dismissed" as const) } : x));
  await save(id, { extraRowsJson: JSON.stringify(extra), suggestionsJson: JSON.stringify(suggestions) });
}

export type Snapshot = {
  version: number;
  createdAt: string;
  project: { id: string; name: string; market: string; marketName: string };
  artwork: { fileName: string; sha256: string; sourceKind: string };
  email: string;
  rows: (BriefRow & { status: Decision["status"] })[];
  doNotChange: Brief["doNotChange"];
  questions: { number: number; text: string; answer: string }[];
  notes: string[];
};
export type VersionDiff = { added: string[]; removed: string[]; changed: { id: string; element: string; before: string; after: string }[]; base: number | null };

export async function createVersion(id: string, note: string | null) {
  const b = await brief(id);
  if (!b.canFinalize) throw new Error(`The brief cannot be finalised yet: ${b.blockers.join(" ")}`);
  const prev = await db.select().from(exportsTable).where(eq(exportsTable.projectId, id)).orderBy(desc(exportsTable.version)).get();
  const version = (prev?.version ?? 0) + 1;
  const snapshot: Snapshot = {
    version,
    createdAt: now(),
    project: { id, name: b.project.name, market: b.project.market, marketName: b.project.marketName },
    artwork: { fileName: b.artwork.fileName, sha256: b.artwork.sha256, sourceKind: b.artwork.sourceKind },
    email: b.project.email,
    rows: b.rows,
    doNotChange: b.doNotChange,
    questions: b.questions.map((q) => ({ number: q.number, text: q.text, answer: !q.answer ? "Not answered" : q.answer.status === "skipped" ? "Skipped" : (q.options.find((o) => o.id === q.answer!.optionId)?.label ?? q.answer.value ?? (q.answer.elementId ? `Element ${q.answer.elementId}` : "")) })),
    notes: b.notes,
  };
  const diff: VersionDiff = { added: [], removed: [], changed: [], base: prev?.version ?? null };
  if (prev) {
    const old = JSON.parse(prev.snapshotJson) as Snapshot;
    const live = (s: Snapshot) => new Map(s.rows.filter((r) => r.status !== "rejected").map((r) => [r.id, r]));
    const a = live(old), c = live(snapshot);
    for (const [rid, r] of c) {
      const o = a.get(rid);
      if (!o) diff.added.push(rid);
      else if (o.finalNext !== r.finalNext || o.current !== r.current) diff.changed.push({ id: rid, element: r.element, before: o.finalNext, after: r.finalNext });
    }
    for (const rid of a.keys()) if (!c.has(rid)) diff.removed.push(rid);
  }
  await db.insert(exportsTable).values({ id: randomUUID(), projectId: id, version, createdAt: snapshot.createdAt, snapshotJson: JSON.stringify(snapshot), diffJson: JSON.stringify(diff), note });
  await save(id, {});
  return { version, diff };
}

export async function getVersion(id: string, version: number) {
  const v = await db.select().from(exportsTable).where(and(eq(exportsTable.projectId, id), eq(exportsTable.version, version))).get();
  if (!v) throw new NotFound("Version not found");
  const p = await load(id);
  return { snapshot: JSON.parse(v.snapshotJson) as Snapshot, diff: JSON.parse(v.diffJson) as VersionDiff, project: p };
}
export type Overview = Awaited<ReturnType<typeof overview>>;
