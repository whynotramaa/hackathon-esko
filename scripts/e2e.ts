import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
const work = join(process.cwd(), ".e2e");
rmSync(work, { recursive: true, force: true });
process.env.BRIEF_DATA_DIR = work;
process.env.BRIEF_LLM_REPLAY_DIR = join(process.cwd(), "fixtures/berry-crunch/llm");
const P = await import("../src/lib/project");
const { buildXlsx } = await import("../src/lib/export/xlsx");
const { annotate } = await import("../src/lib/export/annotate");
const [artFile, market, specFile] = process.argv.slice(2);
const fail = (m: string) => { console.error("FAIL:", m); process.exit(1); };
const id = await P.createProject("Berry Crunch 600 g", market);
await P.setInputs(id, {
  artwork: { bytes: readFileSync(artFile), name: artFile.split("/").pop()!, mime: "" },
  email: readFileSync("fixtures/berry-crunch/email.txt", "utf8"),
  spec: specFile ? { bytes: readFileSync(specFile), name: specFile } : undefined,
});
const { changes } = await P.understand(id);
if (changes.length !== 6 || changes.some((c) => !c.quoteVerified)) fail("changes");
await P.saveChanges(id, changes, true);
const an = await P.analyze(id);
console.log("analysis:", an.errors.map((e) => e.slice(0, 90)), an.graphicLabels.map((l) => `${l.id}=${l.label}`));
let b = await P.brief(id);
console.log(`brief: ${b.rows.length} rows, ${b.questions.length} questions, ${b.doNotChange.length} do-not-change, canFinalize=${b.canFinalize}`);
if (b.canFinalize) fail("should not finalize with open rows");
for (const q of b.questions) {
  const opt = q.options.find((o) => o.id === "keep" || o.id === "same" || o.id === "plain" || o.id === "about" || o.id === "swap" || o.id === "art" || o.id === "remove") ?? q.options[0];
  if (q.ruleId === "quantity.price") await P.setAnswer(id, { questionId: q.id, status: "answered", optionId: null, value: market === "us" ? "$9.99" : "Rs. 489.00", elementId: null });
  else if (q.ruleId === "recipe.nutrition") await P.setAnswer(id, { questionId: q.id, status: "skipped", optionId: null, value: null, elementId: null });
  else if (opt) await P.setAnswer(id, { questionId: q.id, status: "answered", optionId: opt.id, value: null, elementId: null });
  else await P.setAnswer(id, { questionId: q.id, status: "skipped", optionId: null, value: null, elementId: null });
}
b = await P.brief(id);
console.log(`after answers: ${b.rows.length} rows, blocked=${b.counts.blocked}, open questions=${b.counts.openQuestions}`);
for (const r of b.rows) {
  if (r.blocked && r.ruleId?.includes("nutrition")) await P.decide(id, r.id, "edited", "Nutrition values to follow from product team; keep table layout, update all values in v2.", "Supplied later");
  else if (r.blocked) await P.decide(id, r.id, "rejected", null, "Out of scope for this run");
  else await P.decide(id, r.id, "accepted", null, null);
}
b = await P.brief(id);
if (!b.canFinalize) fail(`cannot finalize: ${b.blockers.join(" ")}`);
const v1 = await P.createVersion(id, "First brief");
const barcode = b.rows.find((r) => r.ruleId === "pending.placeholder");
if (!barcode) fail("no barcode row");
await P.decide(id, barcode!.id, "edited", "EAN-13 8901234600013 from GS1, same size and position", "GS1 sent the number");
const v2 = await P.createVersion(id, "Barcode added");
console.log("v1", v1.version, "v2", v2.version, "diff", JSON.stringify(v2.diff));
const { snapshot, diff } = await P.getVersion(id, 2);
mkdirSync(join(work, "out"), { recursive: true });
writeFileSync(join(work, "out", "brief-v2.xlsx"), await buildXlsx(snapshot, diff));
writeFileSync(join(work, "out", "annotated-v2.pdf"), annotate(readFileSync(artFile), b.artwork.mime, snapshot));
console.log("\nFINAL ROWS");
for (const r of snapshot.rows) console.log(`[${r.status}] ${r.element}: ${r.current.slice(0, 50)} → ${r.finalNext.slice(0, 80)}`);
console.log("\nDO NOT CHANGE (first 8):", snapshot.doNotChange.slice(0, 8).map((d) => `${d.element} (${d.panel})${d.note ? " *" + d.note : ""}`).join("; "));
console.log("outputs in", join(work, "out"));
