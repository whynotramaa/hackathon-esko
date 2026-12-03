import * as mupdf from "mupdf";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const OUT = join(process.cwd(), "fixtures", "berry-crunch");
mkdirSync(OUT, { recursive: true });

const MM = 72 / 25.4;
const MARGIN = 15;
const PANELS = [
  { name: "glue", w: 12 },
  { name: "left", w: 60 },
  { name: "front", w: 180 },
  { name: "right", w: 60 },
  { name: "back", w: 180 },
];
const PACK_H = 260;
const PAGE_W = MARGIN * 2 + PANELS.reduce((s, p) => s + p.w, 0);
const PAGE_H = MARGIN * 2 + PACK_H;
const panelX: Record<string, number> = {};
{
  let x = MARGIN;
  for (const p of PANELS) {
    panelX[p.name] = x;
    x += p.w;
  }
}

const regular = new mupdf.Font("Helvetica");
const bold = new mupdf.Font("Helvetica-Bold");
const italic = new mupdf.Font("Helvetica-Oblique");
const fonts = { F1: regular, F2: bold, F3: italic } as const;
type FontKey = keyof typeof fonts;

const ops: string[] = [];
const P = (n: number) => n.toFixed(3);
const X = (mm: number) => mm * MM;
const Y = (mm: number) => (PAGE_H - mm) * MM;

function width(text: string, font: FontKey, size: number) {
  const f = fonts[font];
  let w = 0;
  for (const ch of text) w += f.advanceGlyph(f.encodeCharacter(ch));
  return w * size;
}

function esc(s: string) {
  return s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function fill(rgb: [number, number, number]) {
  ops.push(`${rgb.map(P).join(" ")} rg`);
}

function text(s: string, xmm: number, ymm: number, size: number, font: FontKey = "F1", rgb: [number, number, number] = [0.1, 0.1, 0.12], align: "left" | "center" = "left") {
  const w = width(s, font, size);
  const x = align === "center" ? X(xmm) - w / 2 : X(xmm);
  fill(rgb);
  ops.push(`BT /${font} ${size} Tf ${P(x)} ${P(Y(ymm))} Td (${esc(s)}) Tj ET`);
}

function wrap(s: string, font: FontKey, size: number, maxMm: number) {
  const words = s.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (width(next, font, size) > X(maxMm) && cur) {
      lines.push(cur);
      cur = word;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

function para(s: string, xmm: number, ymm: number, size: number, maxMm: number, font: FontKey = "F1", lead = 1.3, align: "left" | "center" = "left") {
  const lines = wrap(s, font, size, maxMm);
  const step = (size * lead) / MM;
  lines.forEach((l, i) => text(l, align === "center" ? xmm + maxMm / 2 : xmm, ymm + i * step, size, font, undefined, align));
  return ymm + lines.length * step;
}

function rect(xmm: number, ymm: number, wmm: number, hmm: number, rgb: [number, number, number]) {
  fill(rgb);
  ops.push(`${P(X(xmm))} ${P(Y(ymm + hmm))} ${P(X(wmm))} ${P(X(hmm))} re f`);
}

function strokeRect(xmm: number, ymm: number, wmm: number, hmm: number, rgb: [number, number, number], lw = 0.6) {
  ops.push(`${rgb.map(P).join(" ")} RG ${lw} w ${P(X(xmm))} ${P(Y(ymm + hmm))} ${P(X(wmm))} ${P(X(hmm))} re S`);
}

function circle(cxmm: number, cymm: number, rmm: number, rgb: [number, number, number]) {
  const k = 0.5523;
  const cx = X(cxmm), cy = Y(cymm), r = X(rmm);
  fill(rgb);
  ops.push(
    `${P(cx + r)} ${P(cy)} m ${P(cx + r)} ${P(cy + k * r)} ${P(cx + k * r)} ${P(cy + r)} ${P(cx)} ${P(cy + r)} c ` +
      `${P(cx - k * r)} ${P(cy + r)} ${P(cx - r)} ${P(cy + k * r)} ${P(cx - r)} ${P(cy)} c ` +
      `${P(cx - r)} ${P(cy - k * r)} ${P(cx - k * r)} ${P(cy - r)} ${P(cx)} ${P(cy - r)} c ` +
      `${P(cx + k * r)} ${P(cy - r)} ${P(cx + r)} ${P(cy - k * r)} ${P(cx + r)} ${P(cy)} c f`,
  );
}

function fish(cxmm: number, cymm: number, s: number) {
  const cx = X(cxmm), cy = Y(cymm), u = X(s);
  fill([0.95, 0.45, 0.25]);
  ops.push(
    `${P(cx - u)} ${P(cy)} m ${P(cx - u * 0.3)} ${P(cy + u * 0.7)} ${P(cx + u * 0.6)} ${P(cy + u * 0.5)} ${P(cx + u)} ${P(cy)} c ` +
      `${P(cx + u * 0.6)} ${P(cy - u * 0.5)} ${P(cx - u * 0.3)} ${P(cy - u * 0.7)} ${P(cx - u)} ${P(cy)} c f`,
  );
  ops.push(`${P(cx - u)} ${P(cy)} m ${P(cx - u * 1.6)} ${P(cy + u * 0.55)} l ${P(cx - u * 1.6)} ${P(cy - u * 0.55)} l h f`);
  circle(cxmm + s * 0.55, cymm - s * 0.12, s * 0.09, [0.1, 0.1, 0.12]);
}

function berries(xmm: number, ymm: number) {
  const pts: [number, number, number, [number, number, number]][] = [
    [0, 0, 6, [0.78, 0.1, 0.25]],
    [10, 3, 5, [0.25, 0.3, 0.7]],
    [5, 10, 5.5, [0.6, 0.05, 0.2]],
    [16, 11, 4.5, [0.2, 0.25, 0.65]],
    [-7, 9, 4, [0.85, 0.2, 0.3]],
  ];
  for (const [dx, dy, r, c] of pts) circle(xmm + dx, ymm + dy, r, c);
}

function honeyImage() {
  const W = 360, H = 360;
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, W, H], false);
  pix.clear(255);
  const px = pix.getPixels();
  const set = (x: number, y: number, r: number, g: number, b: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 3;
    px[i] = r;
    px[i + 1] = g;
    px[i + 2] = b;
  };
  const hexR = 34;
  const hexes: [number, number][] = [];
  for (let row = 0; row < 6; row++)
    for (let col = 0; col < 6; col++) hexes.push([40 + col * hexR * 1.75 + (row % 2) * hexR * 0.875, 40 + row * hexR * 1.5]);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      for (const [hx, hy] of hexes) {
        const dx = Math.abs(x - hx), dy = Math.abs(y - hy);
        const inHex = dy <= hexR * 0.866 && dx * 0.866 + dy * 0.5 <= hexR * 0.866;
        const inner = dy <= hexR * 0.72 && dx * 0.866 + dy * 0.5 <= hexR * 0.72;
        if (inHex) {
          if (inner) set(x, y, 245, 176 - Math.round(dy * 0.6), 30);
          else set(x, y, 190, 120, 20);
        }
      }
      const cx = 250, cy = 230, r = 70;
      const dy = y - cy, dx = x - cx;
      const inDrop = (dy >= 0 && dx * dx + dy * dy <= r * r) || (dy < 0 && dy > -r * 1.6 && Math.abs(dx) <= r * (1 + dy / (r * 1.6)));
      if (inDrop) {
        const hl = (x - 220) ** 2 + (y - 250) ** 2 < 300;
        if (hl) set(x, y, 255, 236, 170);
        else set(x, y, 222, 140, 10);
      }
    }
  return new mupdf.Image(pix);
}

function ean13(digits12: string) {
  const d = digits12.split("").map(Number);
  const sum = d.reduce((s, v, i) => s + v * (i % 2 ? 3 : 1), 0);
  const check = (10 - (sum % 10)) % 10;
  const all = [...d, check];
  const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
  const G = L.map((p) => p.split("").map((b) => (b === "0" ? "1" : "0")).reverse().join(""));
  const R = L.map((p) => p.split("").map((b) => (b === "0" ? "1" : "0")).join(""));
  const parity = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"][all[0]];
  let bits = "101";
  for (let i = 1; i <= 6; i++) bits += parity[i - 1] === "L" ? L[all[i]] : G[all[i]];
  bits += "01010";
  for (let i = 7; i <= 12; i++) bits += R[all[i]];
  bits += "101";
  return { bits, code: all.join("") };
}

function barcode(xmm: number, ymm: number, digits12: string) {
  const { bits, code } = ean13(digits12);
  const module = 0.33;
  const guard = new Set([0, 1, 2, 45, 46, 47, 48, 49, 92, 93, 94]);
  rect(xmm - 3, ymm - 2, bits.length * module + 6, 27, [1, 1, 1]);
  for (let i = 0; i < bits.length; i++) {
    if (bits[i] !== "1") continue;
    const h = guard.has(i) ? 22.85 : 21.5;
    rect(xmm + i * module, ymm, module, h, [0, 0, 0]);
  }
  text(code[0], xmm - 2.5, ymm + 24.5, 8);
  text(code.slice(1, 7), xmm + 3 * module + 1.2, ymm + 24.5, 8);
  text(code.slice(7), xmm + 50 * module + 1.2, ymm + 24.5, 8);
  return code;
}

const FRONT = panelX.front, BACK = panelX.back, LEFT = panelX.left, RIGHT = panelX.right;
const TOP = MARGIN;

rect(MARGIN, TOP, PAGE_W - MARGIN * 2, PACK_H, [0.99, 0.96, 0.93]);
rect(FRONT, TOP, 180, 70, [0.55, 0.1, 0.3]);
rect(LEFT, TOP, 60, 30, [0.55, 0.1, 0.3]);
rect(RIGHT, TOP, 60, 30, [0.55, 0.1, 0.3]);
rect(BACK, TOP, 180, 24, [0.55, 0.1, 0.3]);

text("Dancing Fish", FRONT + 90, TOP + 22, 30, "F2", [1, 1, 1], "center");
text("GRANOLA CO.", FRONT + 90, TOP + 31, 11, "F1", [1, 0.85, 0.9], "center");
fish(FRONT + 150, TOP + 18, 12);
text("Berry Crunch", FRONT + 90, TOP + 92, 40, "F2", [0.55, 0.1, 0.3], "center");
para("Crunchy oat granola with strawberries, blueberries & cranberries", FRONT + 25, TOP + 104, 12, 130, "F1", 1.3, "center");
text("Start tapping, swishing & shaking your tail fins!", FRONT + 90, TOP + 130, 13, "F3", [0.2, 0.3, 0.6], "center");
berries(FRONT + 40, TOP + 160);
text("Sweetened with golden honey", FRONT + 120, TOP + 205, 10, "F2", [0.6, 0.35, 0], "center");
rect(FRONT + 10, TOP + 222, 46, 10, [0.2, 0.55, 0.3]);
text("HIGH FIBRE", FRONT + 33, TOP + 228.7, 10, "F2", [1, 1, 1], "center");
strokeRect(FRONT + 158, TOP + 222, 8, 8, [0.1, 0.55, 0.2], 1.2);
circle(FRONT + 162, TOP + 226, 2.2, [0.1, 0.55, 0.2]);
text("NET WT 480 g (16.9 oz)", FRONT + 90, TOP + 250, 14, "F2", [0.1, 0.1, 0.12], "center");

text("Dancing Fish", LEFT + 30, TOP + 18, 14, "F2", [1, 1, 1], "center");
text("Why you'll love it", LEFT + 6, TOP + 45, 11, "F2", [0.55, 0.1, 0.3]);
const loves = ["Whole grain rolled oats", "Real strawberries, blueberries", "and cranberries", "Golden honey clusters", "Baked in small batches"];
loves.forEach((l, i) => text(l, LEFT + 6, TOP + 54 + i * 6, 8.5));
text("Serving suggestion", LEFT + 6, TOP + 100, 11, "F2", [0.55, 0.1, 0.3]);
para("Pour 40 g into a bowl and top with cold milk, yogurt or fresh fruit.", LEFT + 6, TOP + 108, 8.5, 48);
fish(LEFT + 30, TOP + 150, 10);
text("Store in a cool, dry place.", LEFT + 6, TOP + 190, 7.5);
text("Reseal after opening.", LEFT + 6, TOP + 195, 7.5);

text("Dancing Fish", RIGHT + 30, TOP + 18, 14, "F2", [1, 1, 1], "center");
circle(RIGHT + 30, TOP + 70, 20, [0.95, 0.75, 0.2]);
text("480 g", RIGHT + 30, TOP + 70, 16, "F2", [0.55, 0.1, 0.3], "center");
text("FAMILY PACK", RIGHT + 30, TOP + 77, 8, "F2", [0.55, 0.1, 0.3], "center");
para("Made with love in Bengaluru by a small team who believe breakfast should make you want to dance.", RIGHT + 6, TOP + 110, 8.5, 48);
para("Best before 9 months from manufacture. Batch No., Mfg. date and Best before: see bottom of pack.", RIGHT + 6, TOP + 160, 7.5, 48);

text("Nutrition & ingredients", BACK + 10, TOP + 15, 14, "F2", [1, 1, 1]);
const ingredients =
  "Ingredients: Rolled Oats (52%), Strawberry Pieces (8%), Honey (8%), Blueberries (6%), Vegetable Oil (Palm Oil, Sunflower Oil), Cranberries (5%), Almonds (4%), Brown Sugar, Rice Crisps, Natural Flavour, Salt.";
let y = para(ingredients, BACK + 10, TOP + 34, 8, 80);
y = para("Allergen information: Contains Oats (gluten) and Almonds. May contain traces of milk, soy and other tree nuts.", BACK + 10, y + 4, 8, 80, "F2");
y = para(
  "Our granola is baked slowly with golden honey and real berries for a crunch that keeps on giving. No artificial colours, no preservatives.",
  BACK + 10,
  y + 6,
  8,
  80,
);

const nx = BACK + 98, ny = TOP + 32;
text("NUTRITIONAL INFORMATION (approx.)", nx, ny, 8, "F2");
const cols = [nx, nx + 34, nx + 52, nx + 68];
text("Per 100 g", cols[1], ny + 6, 7, "F2");
text("Per serve (40 g)", cols[2] - 1, ny + 6, 6, "F2");
text("%RDA*", cols[3] + 2, ny + 6, 7, "F2");
const rows: [string, string, string, string][] = [
  ["Energy (kcal)", "452", "181", "9%"],
  ["Protein (g)", "9.1", "3.6", "7%"],
  ["Carbohydrate (g)", "64.2", "25.7", "-"],
  ["Total Sugars (g)", "18.5", "7.4", "-"],
  ["Added Sugars (g)", "12.0", "4.8", "10%"],
  ["Total Fat (g)", "17.3", "6.9", "10%"],
  ["Saturated Fat (g)", "3.9", "1.6", "7%"],
  ["Trans Fat (g)", "0.1", "0.0", "-"],
  ["Dietary Fibre (g)", "7.8", "3.1", "10%"],
  ["Sodium (mg)", "120", "48", "2%"],
];
rows.forEach((r, i) => {
  const ry = ny + 13 + i * 5;
  text(r[0], cols[0], ry, 7);
  text(r[1], cols[1] + 2, ry, 7);
  text(r[2], cols[2] + 4, ry, 7);
  text(r[3], cols[3] + 4, ry, 7);
});
text("*RDA based on a 2000 kcal diet.", nx, ny + 66, 6);
text("Serving size: 40 g   Servings per pack: 12", nx, ny + 73, 7.5, "F2");

text("Net Quantity: 480 g", BACK + 10, TOP + 150, 9, "F2");
text("MRP Rs. 399.00 (incl. of all taxes)", BACK + 10, TOP + 157, 9, "F2");
text("Unit sale price: Rs. 0.83 per g", BACK + 10, TOP + 163, 8);
para(
  "Manufactured & Marketed by: Dancing Fish Granola Co. Pvt. Ltd., Plot 14, Whitefield Industrial Area, Bengaluru 560066, Karnataka, India.",
  BACK + 10,
  TOP + 172,
  7,
  80,
);
text("FSSAI Lic. No. 11224999000123", BACK + 10, TOP + 190, 7, "F2");
text("Customer care: 1800 123 4567 | care@dancingfish.example", BACK + 10, TOP + 196, 7);
const code = barcode(BACK + 118, TOP + 205, "890123456789");

const doc = new mupdf.PDFDocument();
const res = {
  Font: { F1: doc.addSimpleFont(regular), F2: doc.addSimpleFont(bold), F3: doc.addSimpleFont(italic) },
  XObject: { Im0: doc.addImage(honeyImage()) },
  ColorSpace: {
    CS0: doc.addObject(["Separation", "Dieline", "DeviceCMYK", { FunctionType: 2, Domain: [0, 1], C0: [0, 0, 0, 0], C1: [0, 1, 0, 0], N: 1 }]),
  },
  Properties: {} as Record<string, mupdf.PDFObject>,
};
const ocg = doc.addObject({ Type: "OCG", Name: "(Dieline)" });
res.Properties.OC0 = ocg;
const root = doc.getTrailer().get("Root");
root.put("OCProperties", doc.newDictionary());
root.get("OCProperties").put("OCGs", doc.newArray());
root.get("OCProperties").get("OCGs").push(ocg);
root.get("OCProperties").put("D", doc._toPDFObject({ Order: [ocg], ON: [ocg] }));

const imgX = FRONT + 98, imgY = TOP + 150, imgS = 45;
ops.push(`q ${P(X(imgS))} 0 0 ${P(X(imgS))} ${P(X(imgX))} ${P(Y(imgY + imgS))} cm /Im0 Do Q`);

const die: string[] = ["/OC /OC0 BDC", "/CS0 CS 1 SCN", "0.5 w"];
const bx0 = X(MARGIN), bx1 = X(PAGE_W - MARGIN), by0 = Y(TOP + PACK_H), by1 = Y(TOP);
die.push(`${P(bx0)} ${P(by0)} ${P(bx1 - bx0)} ${P(by1 - by0)} re S`);
die.push("[6 3] 0 d");
let fx = MARGIN;
for (const p of PANELS.slice(0, -1)) {
  fx += p.w;
  die.push(`${P(X(fx))} ${P(by0)} m ${P(X(fx))} ${P(by1)} l S`);
}
die.push("[] 0 d EMC");
const content = [...ops, ...die].join("\n");

doc.insertPage(-1, doc.addPage([0, 0, X(PAGE_W), X(PAGE_H)], 0, res, content));
const pdfBytes = doc.saveToBuffer("compress").asUint8Array();
writeFileSync(join(OUT, "artwork-vector.pdf"), pdfBytes);

const vec = mupdf.Document.openDocument(pdfBytes, "application/pdf");
const page = vec.loadPage(0);
const bounds = page.getBounds();

const outlined = spawnSync("gs", ["-q", "-dNOPAUSE", "-dBATCH", "-dSAFER", "-sDEVICE=pdfwrite", "-dNoOutputFonts", `-sOutputFile=${join(OUT, "artwork-outlined.pdf")}`, join(OUT, "artwork-vector.pdf")]);
if (outlined.status !== 0) console.warn("ghostscript not available, outlined fixture skipped");

const dpi = 150;
const pix = page.toPixmap(mupdf.Matrix.scale(dpi / 72, dpi / 72), mupdf.ColorSpace.DeviceRGB, false, true);
writeFileSync(join(OUT, "artwork-raster.png"), pix.asPNG());

writeFileSync(
  join(OUT, "email.txt"),
  `Hi team, we are moving Berry Crunch from 480 g to 600 g from the next production run. We are also simplifying the recipe: the oil is now sunflower oil only, and we are replacing the honey with date syrup. Please remove the line "Start tapping, swishing & shaking your tail fins!" as marketing is replacing it with new copy "Berry good mornings start with a splash of crunch". The new barcode is coming from the GS1 team next week, so leave that empty for now.\n`,
);

console.log(`fixtures written to ${OUT} (page ${PAGE_W}x${PAGE_H} mm, EAN ${code})`);
