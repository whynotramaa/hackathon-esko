import { z } from "zod";

export const Rect = z.tuple([z.number(), z.number(), z.number(), z.number()]);
export type Rect = z.infer<typeof Rect>;

export const Char = z.object({ c: z.string(), b: Rect });
export const Line = z.object({
  text: z.string(),
  bbox: Rect,
  size: z.number(),
  font: z.string(),
  chars: z.array(Char),
  conf: z.number().optional(),
});
export type Line = z.infer<typeof Line>;

export const Panel = z.object({
  id: z.string(),
  name: z.string(),
  bbox: Rect,
  source: z.enum(["dieline", "user", "page"]),
});
export type Panel = z.infer<typeof Panel>;

export const Element = z.object({
  id: z.string(),
  kind: z.enum(["text", "graphic", "barcode"]),
  bbox: Rect,
  text: z.string(),
  lines: z.array(Line),
  origin: z.enum(["vector", "ocr"]),
  ocrConfidence: z.number().optional(),
  panelId: z.string().nullable(),
  block: z.number().int(),
  role: z.string().default("other"),
  roleSource: z.enum(["pattern", "model", "geometry", "none"]).default("none"),
  label: z.string().optional(),
  barcodeValue: z.string().optional(),
});
export type Element = z.infer<typeof Element>;

export const Artwork = z.object({
  fileName: z.string(),
  mime: z.string(),
  sha256: z.string(),
  sourceKind: z.enum(["pdf-vector", "pdf-outlined", "image"]),
  width: z.number(),
  height: z.number(),
  mmPerUnit: z.number(),
  physicalScaleKnown: z.boolean(),
  renderScale: z.number(),
  panels: z.array(Panel),
  panelsConfirmed: z.boolean().default(false),
  elements: z.array(Element),
  raw: z.object({ lines: z.array(Line), barcodes: z.array(Rect), graphics: z.array(Rect), origin: z.enum(["vector", "ocr"]) }),
  warnings: z.array(z.string()).default([]),
});
export type Artwork = z.infer<typeof Artwork>;

export const Change = z.object({
  id: z.string(),
  kind: z.string(),
  target: z.string(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  quote: z.string(),
  summary: z.string(),
  source: z.enum(["email", "user"]),
  sentence: z.string().optional(),
  quoteVerified: z.boolean().default(false),
});
export type Change = z.infer<typeof Change>;

export const QuestionOption = z.object({ id: z.string(), label: z.string(), value: z.string().nullable() });
export const Question = z.object({
  id: z.string(),
  type: z.enum(["conflict", "missing", "confirm"]),
  ruleId: z.string(),
  changeId: z.string().nullable(),
  text: z.string(),
  why: z.string(),
  elementIds: z.array(z.string()),
  options: z.array(QuestionOption),
  allowFreeText: z.boolean(),
  freeTextLabel: z.string().optional(),
  allowElementPick: z.boolean().default(false),
});
export type Question = z.infer<typeof Question>;

export const Answer = z.object({
  questionId: z.string(),
  status: z.enum(["answered", "skipped"]),
  optionId: z.string().nullable(),
  value: z.string().nullable(),
  elementId: z.string().nullable().optional(),
  at: z.string(),
});
export type Answer = z.infer<typeof Answer>;

export const Source = z.object({
  type: z.enum(["email", "rule", "user", "review"]),
  quote: z.string().optional(),
  ruleId: z.string().optional(),
  questionId: z.string().optional(),
  text: z.string(),
});
export type Source = z.infer<typeof Source>;

export const Confidence = z.object({
  level: z.enum(["high", "medium", "low"]),
  basis: z.string(),
});

export const Row = z.object({
  id: z.string(),
  elementId: z.string(),
  element: z.string(),
  current: z.string(),
  next: z.string(),
  location: z.string(),
  highlight: Rect,
  reason: z.string(),
  source: Source,
  confidence: Confidence,
  blocked: z.string().nullable(),
  note: z.string().nullable(),
  changeId: z.string().nullable(),
  questionId: z.string().nullable(),
  ruleId: z.string().nullable(),
});
export type Row = z.infer<typeof Row>;

export const Decision = z.object({
  rowId: z.string(),
  status: z.enum(["pending", "accepted", "edited", "rejected"]),
  next: z.string().nullable(),
  comment: z.string().nullable(),
  history: z.array(z.object({ at: z.string(), status: z.string(), next: z.string().nullable(), comment: z.string().nullable() })),
});
export type Decision = z.infer<typeof Decision>;

export const Suggestion = z.object({ id: z.string(), elementId: z.string(), reason: z.string(), status: z.enum(["open", "added", "dismissed"]) });
export type Suggestion = z.infer<typeof Suggestion>;

export const ExtractedChanges = z.object({
  changes: z.array(
    z.object({
      kind: z.string(),
      target: z.string(),
      from: z.string().nullable(),
      to: z.string().nullable(),
      quote: z.string(),
      summary: z.string(),
    }),
  ),
});
export const ElementLabels = z.object({ labels: z.array(z.object({ id: z.string(), role: z.string() })) });
export const GraphicLabels = z.object({ labels: z.array(z.object({ id: z.string(), label: z.string() })) });
export const ReviewSuggestions = z.object({ suggestions: z.array(z.object({ elementId: z.string(), reason: z.string() })) });

export type BriefRow = Row & { status: Decision["status"]; finalNext: string; history: Decision["history"]; comment: string | null };
