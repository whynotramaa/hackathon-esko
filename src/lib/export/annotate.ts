import * as mupdf from "mupdf";
import type { Snapshot } from "../project";

const COLORS: Record<string, [number, number, number]> = { high: [0.86, 0.15, 0.15], medium: [0.92, 0.45, 0.05], low: [0.55, 0.2, 0.75] };

export function annotate(bytes: Uint8Array, mime: string, s: Snapshot) {
  let doc: mupdf.PDFDocument;
  if (mime === "application/pdf") doc = new mupdf.PDFDocument(bytes);
  else {
    const img = new mupdf.Image(bytes);
    doc = new mupdf.PDFDocument();
    const w = img.getWidth() * (72 / (img.getXResolution() || 72)), h = img.getHeight() * (72 / (img.getYResolution() || 72));
    const page = doc.addPage([0, 0, w, h], 0, { XObject: { Im0: doc.addImage(img) } }, `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`);
    doc.insertPage(-1, page);
  }
  const page = doc.loadPage(0);
  const toPdf = (r: number[]) => r as mupdf.Rect;
  const rows = s.rows.filter((r) => r.status !== "rejected");
  rows.forEach((r, i) => {
    const pad = 2;
    const box: mupdf.Rect = [r.highlight[0] - pad, r.highlight[1] - pad, r.highlight[2] + pad, r.highlight[3] + pad];
    const color = r.blocked ? COLORS.low : COLORS[r.confidence.level] ?? COLORS.high;
    const sq = page.createAnnotation("Square");
    sq.setRect(toPdf(box));
    sq.setColor(color);
    sq.setBorderWidth(1.5);
    sq.setAuthor("Revision Brief");
    sq.setContents(`#${i + 1} ${r.element}\nCurrent: ${r.current}\nNew: ${r.finalNext}\nReason: ${r.reason}\nSource: ${r.source.text}`);
    sq.update();
    const tag = page.createAnnotation("FreeText");
    const size = 9;
    const label = `${i + 1}`;
    const w = 6 + label.length * 5.5;
    tag.setRect(toPdf([box[0], box[1] - 13, box[0] + w, box[1] - 1]));
    tag.setDefaultAppearance("Helv", size, [1, 1, 1]);
    tag.setColor(color);
    tag.setContents(label);
    tag.setAuthor("Revision Brief");
    tag.update();
  });
  return doc.saveToBuffer("compress").asUint8Array();
}
