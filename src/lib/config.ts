import { z } from "zod";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const regex = z.string().refine((s) => {
  try {
    new RegExp(s, "i");
    return true;
  } catch {
    return false;
  }
}, "invalid regular expression");

export const AppConfig = z.object({
  market: z.string(),
  markets: z.array(z.string()).min(1),
  render: z.object({ dpi: z.number().positive(), ocrDpi: z.number().positive() }),
  ocr: z.object({ minVectorCharsPerPage: z.number().int().nonnegative(), minConfidence: z.number().min(0).max(1), assumedImageDpi: z.number().positive() }),
  panels: z.object({
    dielineNames: z.array(z.string()),
    nonPrintingLayers: z.array(z.string()),
    gridMm: z.number().positive(),
    minPanelWidthMm: z.number().positive(),
    minPanelAreaMm2: z.number().positive(),
    names: z.array(z.string()).min(1),
    labelAliases: z.record(z.string(), z.array(z.string())),
    glueFlapMaxWidthMm: z.number().nonnegative(),
    narrowPanelRatio: z.number().positive(),
  }),
  regions: z.object({ columns: z.array(z.string()).length(3), rows: z.array(z.string()).length(3) }),
  layout: z.object({ blockGapFactor: z.number().positive(), lineGapFactor: z.number().positive() }),
  barcode: z.object({ minBars: z.number().int().positive(), maxBarWidthMm: z.number().positive(), minBarHeightMm: z.number().positive(), heightToleranceMm: z.number().nonnegative() }),
  graphics: z.object({
    minAreaMm2: z.number().nonnegative(),
    mergeGapMm: z.number().nonnegative(),
    ignoreAreaFractionOfPanel: z.number().min(0).max(1),
    local: z.object({ enabled: z.boolean(), model: z.string().min(1), minScore: z.number().min(0).max(1), template: z.string().includes("{}"), labels: z.array(z.string().min(1)).min(2) }),
  }),
  matching: z.object({ fuzzyThreshold: z.number().min(0).max(1), minQuoteChars: z.number().int().nonnegative() }),
  llm: z.object({
    temperature: z.number().min(0).max(2),
    retries: z.number().int().min(0).max(3),
    maxElementsPerClassifyCall: z.number().int().positive(),
  }),
});

export const MarketConfig = z.object({
  id: z.string(),
  name: z.string(),
  regulations: z.array(z.string()),
  quantities: z.array(
    z.object({
      id: z.string(),
      dimension: z.string(),
      aliases: z.array(z.string()).min(1),
      toBase: z.number().positive(),
      imperial: z.boolean().optional(),
      decimals: z.number().int().min(0).max(4).optional(),
    }),
  ),
  currency: z.object({ symbols: z.array(z.string()).min(1), decimals: z.number().int().min(0).max(4) }),
  unitSalePrice: z
    .object({
      reference: z.string(),
      bands: z.array(z.object({ maxBaseQty: z.number().nullable(), perBaseQty: z.number().positive(), label: z.string(), volumeLabel: z.string() })).min(1),
    })
    .nullable(),
  netQuantityNumeralHeight: z.object({
    reference: z.string(),
    capHeightRatio: z.number().positive().max(1),
    bands: z.array(z.object({ maxPanelAreaCm2: z.number().nullable(), minHeightMm: z.number().positive() })).min(1),
    principalPanel: z.string(),
    requireOnPrincipalPanel: z.boolean(),
    requiredUnitSystems: z.array(z.enum(["metric", "imperial"])),
    placement: z.string().optional(),
    declarationFormat: z.string(),
  }),
  dietaryClaimAuthorities: z.record(z.string(), z.string()),
});

export const VocabularyConfig = z.object({
  changeKinds: z.array(z.object({ id: z.string(), description: z.string() })).min(1),
  roles: z.array(z.object({ id: z.string(), label: z.string(), patterns: z.array(regex) })).min(1),
  animalDerivedIngredients: z.array(z.string()),
  dietaryClaims: z.array(z.object({ id: z.string(), label: z.string(), patterns: z.array(regex) })),
  textEquivalences: z.array(z.tuple([z.string(), z.string()])),
  ingredientListPrefix: regex,
  quidPattern: regex,
  nutritionPerPackPatterns: z.array(regex),
  servingSizePatterns: z.array(regex),
  servingsPerPackPatterns: z.array(regex),
  specFields: z.object({ barcode: z.array(z.string()), netQuantity: z.array(z.string()), ignore: z.array(z.string()) }),
});

export const RuleOps = [
  "replace_quantity_everywhere",
  "recompute_servings",
  "flag_role",
  "derive_unit_price",
  "check_numeral_height",
  "edit_ingredient_list",
  "restrict_ingredient",
  "find_mentions",
  "find_imagery",
  "confirm_role",
  "ask_claim",
  "locate_copy",
  "place_copy",
  "placeholder",
  "update_element",
] as const;

export const Rule = z
  .object({
    id: z.string(),
    when: z.object({ kinds: z.array(z.string()).min(1), fromIn: z.string().optional() }),
    op: z.enum(RuleOps),
    role: z.string().optional(),
    reason: z.string(),
    question: z.string().optional(),
    keepOption: z.string().optional(),
    answerKey: z.string().optional(),
    dependsOn: z.string().optional(),
    once: z.boolean().optional(),
    excludeRoles: z.array(z.string()).optional(),
    onlyIfPatterns: z.string().optional(),
    imperialReason: z.string().optional(),
    quidQuestion: z.string().optional(),
    addQuestion: z.string().optional(),
    conflictQuestion: z.string().optional(),
    notFoundQuestion: z.string().optional(),
    claim: z.string().optional(),
    newValue: z.string().optional(),
  })
  .passthrough();

export const RulesConfig = z.object({ rules: z.array(Rule) });

const Prompt = z.object({ system: z.string().min(1), user: z.string().min(1) });
export const PromptsConfig = z.object({ extractChanges: Prompt, classifyElements: Prompt, labelGraphics: Prompt, reviewBrief: Prompt });

export type AppConfig = z.infer<typeof AppConfig>;
export type MarketConfig = z.infer<typeof MarketConfig>;
export type VocabularyConfig = z.infer<typeof VocabularyConfig>;
export type RulesConfig = z.infer<typeof RulesConfig>;
export type Rule = z.infer<typeof Rule>;
export type PromptsConfig = z.infer<typeof PromptsConfig>;

export const CONFIG_FILES = {
  app: { file: "app.json", schema: AppConfig },
  vocabulary: { file: "vocabulary.json", schema: VocabularyConfig },
  rules: { file: "rules.json", schema: RulesConfig },
  prompts: { file: "prompts.json", schema: PromptsConfig },
} as const;
export type ConfigName = keyof typeof CONFIG_FILES | `market:${string}`;

export function marketConfig(id?: string | null): MarketConfig {
  const c = config();
  return (id && c.markets[id]) || c.market;
}

export type Config = { app: AppConfig; market: MarketConfig; markets: Record<string, MarketConfig>; vocabulary: VocabularyConfig; rules: RulesConfig; prompts: PromptsConfig };

export const configDir = () => process.env.BRIEF_CONFIG_DIR ?? join(/*turbopackIgnore: true*/ process.cwd(), "config");

function readJson(path: string) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function marketPath(id: string) {
  return join(configDir(), "markets", `${id}.json`);
}

export function loadConfig(): Config {
  const errors: string[] = [];
  const parse = <T>(name: string, path: string, schema: z.ZodType<T>): T => {
    if (!existsSync(path)) {
      errors.push(`${name}: missing file ${path}`);
      return undefined as T;
    }
    const r = schema.safeParse(readJson(path));
    if (!r.success) errors.push(`${name}: ${z.prettifyError(r.error)}`);
    return r.data as T;
  };
  const app = parse("app", join(configDir(), CONFIG_FILES.app.file), AppConfig);
  const vocabulary = parse("vocabulary", join(configDir(), CONFIG_FILES.vocabulary.file), VocabularyConfig);
  const rules = parse("rules", join(configDir(), CONFIG_FILES.rules.file), RulesConfig);
  const prompts = parse("prompts", join(configDir(), CONFIG_FILES.prompts.file), PromptsConfig);
  const markets: Record<string, MarketConfig> = {};
  for (const id of app?.markets ?? []) markets[id] = parse(`market ${id}`, marketPath(id), MarketConfig);
  const market = markets[app?.market ?? ""];
  if (app && !market) errors.push(`app: default market "${app.market}" is not listed in markets`);
  if (errors.length) throw new Error(`Invalid configuration:\n${errors.join("\n")}`);
  if (vocabulary) {
    const kinds = new Set(vocabulary.changeKinds.map((k) => k.id));
    for (const r of rules.rules) for (const k of r.when.kinds) if (!kinds.has(k)) errors.push(`rules: ${r.id} uses unknown change kind "${k}"`);
    const roles = new Set(vocabulary.roles.map((r) => r.id));
    for (const r of rules.rules) if (r.role && !roles.has(r.role)) errors.push(`rules: ${r.id} uses unknown role "${r.role}"`);
  }
  if (errors.length) throw new Error(`Invalid configuration:\n${errors.join("\n")}`);
  return { app, market, markets, vocabulary, rules, prompts };
}

let cached: Config | null = null;
export function config(): Config {
  if (!cached) cached = loadConfig();
  return cached;
}

function pathFor(name: ConfigName) {
  if (name.startsWith("market:")) {
    const id = name.slice(7);
    if (!/^[a-z0-9_-]+$/.test(id)) throw new Error("invalid market id");
    return marketPath(id);
  }
  return join(configDir(), CONFIG_FILES[name as keyof typeof CONFIG_FILES].file);
}

export function readConfigText(name: ConfigName) {
  return readFileSync(pathFor(name), "utf8");
}

export function writeConfigText(name: ConfigName, text: string) {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Error(`Not valid JSON: ${(e as Error).message}`);
  }
  const schema = name.startsWith("market:") ? MarketConfig : CONFIG_FILES[name as keyof typeof CONFIG_FILES].schema;
  const r = (schema as z.ZodType).safeParse(json);
  if (!r.success) throw new Error(z.prettifyError(r.error));
  const path = pathFor(name);
  const previous = existsSync(path) ? readFileSync(path, "utf8") : null;
  writeFileSync(path, JSON.stringify(json, null, 2) + "\n");
  try {
    cached = loadConfig();
  } catch (e) {
    if (previous !== null) writeFileSync(path, previous);
    cached = loadConfig();
    throw e;
  }
}
