import { join } from "node:path";
import { config } from "../config";
import { dataDir } from "../db";

type Classifier = (image: unknown, labels: string[], opts: { hypothesis_template: string }) => Promise<{ label: string; score: number }[]>;
const g = globalThis as unknown as { __clip?: Promise<{ clf: Classifier; RawImage: typeof import("@huggingface/transformers").RawImage }> };

async function load() {
  const cfg = config().app.graphics.local;
  g.__clip ??= (async () => {
    const t = await import("@huggingface/transformers");
    t.env.cacheDir = join(dataDir(), "models");
    const clf = (await t.pipeline("zero-shot-image-classification", cfg.model, { dtype: "q8" })) as unknown as Classifier;
    return { clf, RawImage: t.RawImage };
  })().catch((e) => {
    g.__clip = undefined;
    throw e;
  });
  return g.__clip;
}

export async function labelGraphicsLocally(images: { id: string; png: Uint8Array }[], terms: string[]) {
  const cfg = config().app.graphics.local;
  if (!cfg.enabled) throw new Error("Local image labelling is turned off in app.json.");
  const labels = [...new Set([...terms.map((t) => t.trim().toLowerCase()).filter(Boolean), ...cfg.labels])];
  const { clf, RawImage } = await load();
  const out: { id: string; label: string; score: number }[] = [];
  for (const im of images) {
    const img = await RawImage.fromBlob(new Blob([Buffer.from(im.png)], { type: "image/png" }));
    const [top] = await clf(img, labels, { hypothesis_template: cfg.template });
    out.push({ id: im.id, label: top && top.score >= cfg.minScore ? top.label : "unidentified graphic", score: top?.score ?? 0 });
  }
  return out;
}
