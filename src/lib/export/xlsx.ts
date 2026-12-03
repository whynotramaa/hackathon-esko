import ExcelJS from "exceljs";
import type { Snapshot, VersionDiff } from "../project";

const STATUS_FILL: Record<string, string> = { accepted: "FFDCFCE7", edited: "FFDBEAFE", rejected: "FFF3F4F6", pending: "FFFEF3C7" };

export async function buildXlsx(s: Snapshot, diff: VersionDiff) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Revision Brief";
  wb.created = new Date(s.createdAt);
  const head = (ws: ExcelJS.Worksheet) => {
    const r = ws.getRow(1);
    r.font = { bold: true, color: { argb: "FFFFFFFF" } };
    r.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F2937" } };
    r.alignment = { vertical: "middle", wrapText: true };
    r.height = 22;
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } };
  };

  const info = wb.addWorksheet("Summary");
  info.columns = [{ width: 26 }, { width: 100 }];
  const changed = new Set([...diff.added, ...diff.changed.map((c) => c.id)]);
  [
    ["Project", s.project.name],
    ["Version", `v${s.version}${diff.base ? ` (changes since v${diff.base}: ${diff.added.length} added, ${diff.changed.length} changed, ${diff.removed.length} removed)` : ""}`],
    ["Created", new Date(s.createdAt).toLocaleString()],
    ["Market", s.project.marketName],
    ["Artwork file", `${s.artwork.fileName} (sha256 ${s.artwork.sha256.slice(0, 16)}…, ${s.artwork.sourceKind})`],
    ["Rows to change", String(s.rows.filter((r) => r.status !== "rejected").length)],
    ["Rows rejected", String(s.rows.filter((r) => r.status === "rejected").length)],
    ["Change email", s.email],
    ...s.notes.map((n, i) => [i === 0 ? "Notes" : "", n]),
  ].forEach((r) => info.addRow(r));
  info.getColumn(1).font = { bold: true };
  info.getColumn(2).alignment = { wrapText: true, vertical: "top" };

  const ws = wb.addWorksheet("Revision brief");
  ws.columns = [
    { header: "#", key: "n", width: 5 },
    { header: "Element", key: "element", width: 24 },
    { header: "Current value on artwork", key: "current", width: 48 },
    { header: "New value", key: "next", width: 48 },
    { header: "Location on artwork", key: "location", width: 36 },
    { header: "Reason for change", key: "reason", width: 44 },
    { header: "Source (email line or user answer)", key: "source", width: 44 },
    { header: "Confidence", key: "confidence", width: 22 },
    { header: "Status", key: "status", width: 12 },
    { header: "Notes", key: "notes", width: 40 },
  ];
  head(ws);
  let n = 0;
  for (const r of s.rows.filter((x) => x.status !== "rejected")) {
    n++;
    const row = ws.addRow({
      n,
      element: r.element,
      current: r.current,
      next: r.finalNext,
      location: r.location,
      reason: r.reason,
      source: r.source.text,
      confidence: `${r.confidence.level}: ${r.confidence.basis}`,
      status: `${r.status}${changed.has(r.id) ? ` (new in v${s.version})` : ""}`,
      notes: [r.note, r.comment].filter(Boolean).join(" "),
    });
    row.alignment = { wrapText: true, vertical: "top" };
    row.getCell("status").fill = { type: "pattern", pattern: "solid", fgColor: { argb: STATUS_FILL[r.status] } };
    if (changed.has(r.id)) row.getCell("next").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFDE68A" } };
  }

  const dnc = wb.addWorksheet("Do not change");
  dnc.columns = [
    { header: "Element", key: "element", width: 26 },
    { header: "Panel", key: "panel", width: 16 },
    { header: "Content", key: "text", width: 70 },
    { header: "Location", key: "location", width: 40 },
    { header: "Note", key: "note", width: 40 },
  ];
  head(dnc);
  for (const d of s.doNotChange) dnc.addRow({ element: d.element, panel: d.panel, text: d.text, location: d.location, note: d.note ?? "" }).alignment = { wrapText: true, vertical: "top" };

  const rej = s.rows.filter((r) => r.status === "rejected");
  if (rej.length) {
    const wr = wb.addWorksheet("Rejected proposals");
    wr.columns = [{ header: "Element", key: "e", width: 26 }, { header: "Proposed", key: "p", width: 60 }, { header: "Why it was proposed", key: "r", width: 60 }, { header: "Comment", key: "c", width: 40 }];
    head(wr);
    for (const r of rej) wr.addRow({ e: r.element, p: r.next, r: r.reason, c: r.comment ?? "" }).alignment = { wrapText: true, vertical: "top" };
  }

  const qa = wb.addWorksheet("Questions & answers");
  qa.columns = [{ header: "Q", key: "n", width: 6 }, { header: "Question", key: "q", width: 90 }, { header: "Answer", key: "a", width: 50 }];
  head(qa);
  for (const q of s.questions) qa.addRow({ n: `Q${q.number}`, q: q.text, a: q.answer }).alignment = { wrapText: true, vertical: "top" };

  if (diff.base) {
    const dw = wb.addWorksheet(`Changes since v${diff.base}`);
    dw.columns = [{ header: "Change", key: "k", width: 12 }, { header: "Element", key: "e", width: 28 }, { header: "Before", key: "b", width: 60 }, { header: "After", key: "a", width: 60 }];
    head(dw);
    const byId = new Map(s.rows.map((r) => [r.id, r]));
    for (const id of diff.added) dw.addRow({ k: "Added", e: byId.get(id)?.element ?? id, b: "", a: byId.get(id)?.finalNext ?? "" });
    for (const c of diff.changed) dw.addRow({ k: "Changed", e: c.element, b: c.before, a: c.after });
    for (const id of diff.removed) dw.addRow({ k: "Removed", e: id, b: "", a: "" });
    dw.eachRow((r) => (r.alignment = { wrapText: true, vertical: "top" }));
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
