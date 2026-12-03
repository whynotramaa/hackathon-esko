import type { PaddleOcrService, PaddleOcrResult } from "ppu-paddle-ocr";

let service: Promise<PaddleOcrService> | null = null;

async function getService() {
  if (!service) {
    service = (async () => {
      const { PaddleOcrService } = await import("ppu-paddle-ocr");
      const s = new PaddleOcrService();
      await s.initialize();
      return s;
    })();
    service.catch(() => (service = null));
  }
  return service;
}

export async function ocrPng(png: Uint8Array) {
  const s = await getService();
  const buf = png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer;
  const result = await s.recognize(buf, { flatten: false });
  const groups = (result as PaddleOcrResult).lines;
  const merged: { text: string; confidence: number; box: { x: number; y: number; width: number; height: number } }[] = [];
  for (const group of groups) {
    const items = [...group].sort((a, b) => a.box.x - b.box.x);
    let cur: (typeof merged)[number] | null = null;
    for (const it of items) {
      if (cur && it.box.x - (cur.box.x + cur.box.width) < Math.max(cur.box.height, it.box.height) * 1.5) {
        const x1 = Math.max(cur.box.x + cur.box.width, it.box.x + it.box.width);
        const y0 = Math.min(cur.box.y, it.box.y), y1 = Math.max(cur.box.y + cur.box.height, it.box.y + it.box.height);
        cur = { text: `${cur.text} ${it.text}`, confidence: Math.min(cur.confidence, it.confidence), box: { x: cur.box.x, y: y0, width: x1 - cur.box.x, height: y1 - y0 } };
        merged[merged.length - 1] = cur;
      } else {
        cur = { text: it.text, confidence: it.confidence, box: { ...it.box } };
        merged.push(cur);
      }
    }
  }
  return merged;
}
