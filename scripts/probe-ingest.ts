import { readFileSync } from "node:fs";
import { ingestArtwork } from "../src/lib/artwork/ingest";
const f = process.argv[2];
const a = await ingestArtwork(readFileSync(f), f, "");
console.log(a.sourceKind, a.panels.map((p) => `${p.id}:${p.name}`).join(" "), a.warnings);
for (const e of a.elements) console.log(e.id, e.kind, e.panelId, e.block, JSON.stringify(e.text.slice(0, 90)), e.lines[0]?.size ?? "");
