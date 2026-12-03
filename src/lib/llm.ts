import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { GoogleGenAI } from "@google/genai";
import OpenAI from "openai";
import { createChatGPT, type ChatGPTClient, type ResponseInputPart } from "@siwc/local";
import { config } from "./config";
import { db, llmCache } from "./db";
import { credentialEncryption } from "./secrets";
import { getKey, PROVIDERS, providerSettings, setSetting, type ProviderId } from "./settings";

export type ImageInput = { id: string; png: Uint8Array };
export type LlmCall<T> = {
  task: string;
  schema: z.ZodType<T>;
  system: string;
  user: string;
  images?: ImageInput[];
  validate?: (data: T) => string | null;
  force?: boolean;
};
export type LlmResult<T> = { data: T; provider: ProviderId | "cache"; model: string; cached: boolean; attempts: string[] };

const g = globalThis as unknown as { __chatgpt?: ChatGPTClient; __noTextFormat?: boolean };

function openBrowser(url: string) {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  spawn(cmd, args, { detached: true, stdio: "ignore" }).unref();
}

export function chatgpt(): ChatGPTClient {
  if (!g.__chatgpt) {
    g.__chatgpt = createChatGPT({
      appName: "Revision Brief",
      appId: "revision-brief",
      redirectPort: Number(process.env.CHATGPT_REDIRECT_PORT ?? 47615),
      credentialEncryption,
      sendHostId: true,
      openBrowser,
    });
  }
  return g.__chatgpt;
}

export const PROVIDER_NAME: Record<ProviderId, string> = { gemini: "Gemini", openrouter: "OpenRouter", chatgpt: "ChatGPT" };
export type ModelInfo = { id: string; name: string; images?: boolean };

export async function listGeminiModels(apiKey?: string): Promise<ModelInfo[]> {
  const key = apiKey ?? (await getKey("gemini"));
  if (!key) return [];
  const ai = new GoogleGenAI({ apiKey: key });
  const out: ModelInfo[] = [];
  const pager = await ai.models.list({ config: { pageSize: 100 } });
  for await (const m of pager) {
    if (!m.name || !(m.supportedActions ?? []).includes("generateContent")) continue;
    out.push({ id: m.name.replace(/^models\//, ""), name: m.displayName ?? m.name, images: true });
  }
  return out;
}

export async function listOpenrouterModels(apiKey?: string): Promise<ModelInfo[]> {
  const key = apiKey ?? (await getKey("openrouter"));
  if (!key) return [];
  const r = await fetch("https://openrouter.ai/api/v1/models", { headers: { authorization: `Bearer ${key}` } });
  if (!r.ok) throw new Error(`OpenRouter answered ${r.status}`);
  const body = (await r.json()) as { data: { id: string; name: string; architecture?: { input_modalities?: string[]; output_modalities?: string[] } }[] };
  return body.data
    .filter((m) => (m.architecture?.output_modalities ?? ["text"]).includes("text"))
    .map((m) => ({ id: m.id, name: m.name, images: (m.architecture?.input_modalities ?? []).includes("image") }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function checkOpenrouterKey(key: string) {
  const r = await fetch("https://openrouter.ai/api/v1/key", { headers: { authorization: `Bearer ${key}` } });
  if (!r.ok) throw new Error(r.status === 401 ? "OpenRouter did not accept the key." : `OpenRouter answered ${r.status}.`);
}

export async function listChatgptModels(): Promise<ModelInfo[]> {
  const session = await chatgpt().getSession();
  if (session.status !== "connected" || !session.sharing) return [];
  return (await chatgpt().listModels()).map((m) => ({ id: m.slug, name: m.displayName }));
}

export class ModelNotChosen extends Error {}

async function modelFor(p: ProviderId) {
  const s = await providerSettings();
  const chosen = { chatgpt: s.chatgptModel, gemini: s.geminiModel, openrouter: s.openrouterModel }[p];
  if (!chosen) throw new ModelNotChosen(`no ${PROVIDER_NAME[p]} model chosen`);
  return chosen;
}

async function available(p: ProviderId) {
  if (p === "gemini" || p === "openrouter") return !!(await getKey(p));
  try {
    const s = await chatgpt().getSession();
    return s.status === "connected" && s.sharing;
  } catch {
    return false;
  }
}

function jsonSchema(schema: z.ZodType) {
  const js = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>;
  delete js.$schema;
  return js;
}

function parseJson(text: string) {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const start = t.search(/[{[]/);
  return JSON.parse(start > 0 ? t.slice(start) : t);
}

async function callGemini(model: string, system: string, user: string, images: ImageInput[], schema: z.ZodType) {
  const key = await getKey("gemini");
  if (!key) throw new Error("No Gemini API key is set.");
  const ai = new GoogleGenAI({ apiKey: key });
  const res = await ai.models.generateContent({
    model,
    contents: [{ role: "user", parts: [{ text: user }, ...images.map((i) => ({ inlineData: { mimeType: "image/png", data: Buffer.from(i.png).toString("base64") } }))] }],
    config: { systemInstruction: system, temperature: config().app.llm.temperature, responseMimeType: "application/json", responseJsonSchema: jsonSchema(schema) },
  });
  return res.text ?? "";
}

async function callOpenrouter(model: string, system: string, user: string, images: ImageInput[], schema: z.ZodType, task: string) {
  const key = await getKey("openrouter");
  if (!key) throw new Error("No OpenRouter API key is set.");
  const client = new OpenAI({ apiKey: key, baseURL: "https://openrouter.ai/api/v1", defaultHeaders: { "X-Title": "Revision Brief" } });
  const content: OpenAI.Chat.ChatCompletionContentPart[] = [{ type: "text", text: user }, ...images.map((i) => ({ type: "image_url" as const, image_url: { url: `data:image/png;base64,${Buffer.from(i.png).toString("base64")}` } }))];
  const send = (withFormat: boolean) =>
    client.chat.completions.create({
      model,
      temperature: config().app.llm.temperature,
      messages: [{ role: "system", content: system }, { role: "user", content: images.length ? content : user }],
      ...(withFormat ? { response_format: { type: "json_schema" as const, json_schema: { name: task.replace(/[^a-zA-Z0-9_-]/g, "_"), schema: jsonSchema(schema), strict: false } } } : {}),
    });
  let res;
  try {
    res = await send(true);
  } catch (e) {
    if (!/response_format|json_schema|structured|not support/i.test(String((e as Error).message))) throw e;
    res = await send(false);
  }
  return res.choices[0]?.message?.content ?? "";
}

async function callChatgpt(model: string, system: string, user: string, images: ImageInput[], schema: z.ZodType, task: string) {
  const session = await chatgpt().getSession();
  if (session.status !== "connected") throw new Error("Sign in with ChatGPT first.");
  if (!session.sharing) throw new Error("ChatGPT plan usage is not enabled for this app (token sharing is off). Enable it in your ChatGPT settings or reconnect.");
  const content: string | ResponseInputPart[] = images.length
    ? [{ type: "input_text", text: user }, ...images.map((i) => ({ type: "input_image" as const, image_url: `data:image/png;base64,${Buffer.from(i.png).toString("base64")}`, detail: "low" as const }))]
    : user;
  const send = (withFormat: boolean) =>
    chatgpt().streamResponse({
      model,
      instructions: system,
      input: [{ role: "user", content }],
      ...(withFormat ? { textFormat: { type: "json_schema" as const, name: task.replace(/[^a-zA-Z0-9_-]/g, "_"), schema: jsonSchema(schema), strict: false } } : {}),
    });
  if (g.__noTextFormat) return (await send(false)).text;
  try {
    return (await send(true)).text;
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    if (/format|schema|param|unsupported|invalid_request/i.test(msg)) {
      g.__noTextFormat = true;
      return (await send(false)).text;
    }
    throw e;
  }
}

export function cacheKey(task: string, system: string, user: string, images: ImageInput[], schema: z.ZodType) {
  return createHash("sha256")
    .update(JSON.stringify([task, system, user, images.map((i) => createHash("sha256").update(i.png).digest("hex")), jsonSchema(schema)]))
    .digest("hex");
}

export async function callJson<T>(call: LlmCall<T>): Promise<LlmResult<T>> {
  const images = call.images ?? [];
  const key = cacheKey(call.task, call.system, call.user, images, call.schema);
  if (!call.force) {
    const hit = await db.select().from(llmCache).where(eq(llmCache.key, key)).get();
    if (hit) {
      const parsed = call.schema.safeParse(JSON.parse(hit.response));
      if (parsed.success) return { data: parsed.data, provider: "cache", model: `${hit.provider}/${hit.model}`, cached: true, attempts: [] };
    }
  }
  const replay = process.env.BRIEF_LLM_REPLAY_DIR;
  if (replay && existsSync(join(replay, `${call.task}.json`))) {
    const parsed = call.schema.safeParse(JSON.parse(readFileSync(join(replay, `${call.task}.json`), "utf8")));
    if (!parsed.success) throw new InvalidOutput(`Replay ${call.task}: ${z.prettifyError(parsed.error)}`);
    const problem = call.validate?.(parsed.data);
    if (problem) throw new InvalidOutput(`Replay ${call.task}: ${problem}`);
    return { data: parsed.data, provider: "cache", model: "replay", cached: true, attempts: [] };
  }
  const s = await providerSettings();
  const order: ProviderId[] = [s.provider, ...PROVIDERS.filter((p) => p !== s.provider)];
  const attempts: string[] = [];
  for (const p of order) {
    if (!(await available(p))) {
      attempts.push(`${p}: not connected`);
      continue;
    }
    if (images.length && p === "chatgpt" && s.chatgptImages === "fail") {
      attempts.push("chatgpt: image input not supported under plan usage (tested)");
      continue;
    }
    let model: string;
    try {
      model = await modelFor(p);
    } catch (e) {
      attempts.push(`${p}: ${(e as Error).message}`);
      continue;
    }
    let user = call.user;
    for (let i = 0; i <= config().app.llm.retries; i++) {
      try {
        const text =
          p === "gemini" ? await callGemini(model, call.system, user, images, call.schema) : p === "openrouter" ? await callOpenrouter(model, call.system, user, images, call.schema, call.task) : await callChatgpt(model, call.system, user, images, call.schema, call.task);
        let json: unknown;
        try {
          json = parseJson(text);
        } catch {
          throw new InvalidOutput("The response was not valid JSON.");
        }
        const parsed = call.schema.safeParse(json);
        if (!parsed.success) throw new InvalidOutput(z.prettifyError(parsed.error));
        const problem = call.validate?.(parsed.data);
        if (problem) throw new InvalidOutput(problem);
        await db.insert(llmCache).values({ key, task: call.task, provider: p, model, response: JSON.stringify(parsed.data), createdAt: new Date().toISOString() }).onConflictDoUpdate({ target: llmCache.key, set: { response: JSON.stringify(parsed.data), provider: p, model } });
        if (images.length && p === "chatgpt" && s.chatgptImages !== "ok") await setSetting("chatgptImages", "ok");
        return { data: parsed.data, provider: p, model, cached: false, attempts };
      } catch (e) {
        const msg = (e as Error).message ?? String(e);
        attempts.push(`${p}/${model} attempt ${i + 1}: ${msg.slice(0, 300)}`);
        if (images.length && p === "chatgpt" && !(e instanceof InvalidOutput)) {
          await setSetting("chatgptImages", "fail");
          await setSetting("chatgptImagesDetail", msg.slice(0, 300));
          break;
        }
        if (!(e instanceof InvalidOutput)) break;
        user = `${call.user}\n\nYour previous answer was rejected: ${msg}\nReturn corrected JSON only.`;
      }
    }
  }
  throw new LlmUnavailable(attempts);
}

export class InvalidOutput extends Error {}
export class LlmUnavailable extends Error {
  constructor(public attempts: string[]) {
    super(
      attempts.length && attempts.every((a) => a.endsWith("not connected"))
        ? "No AI provider is connected. Add a Gemini or OpenRouter key, or sign in with ChatGPT."
        : attempts.some((a) => a.includes("model chosen")) && attempts.every((a) => a.endsWith("not connected") || a.includes("model chosen"))
          ? "Pick a model first. A provider is connected, but no model is chosen for it."
          : `No AI provider produced a valid answer. ${attempts.join(" | ")}`,
    );
  }
}

export async function testChatgptImages() {
  const W = 64;
  const { Pixmap, ColorSpace } = await import("mupdf");
  const pix = new Pixmap(ColorSpace.DeviceRGB, [0, 0, W, W], false);
  pix.clear(255);
  const px = pix.getPixels();
  for (let y = 16; y < 48; y++) for (let x = 16; x < 48; x++) px.set([220, 30, 30], (y * W + x) * 3);
  const png = pix.asPNG();
  const model = await modelFor("chatgpt");
  try {
    const text = await callChatgpt(model, "Answer with JSON only.", 'What colour is the square in the image? Return {"colour": string}.', [{ id: "probe", png }], z.object({ colour: z.string() }), "image_probe");
    const ok = /red/i.test(text);
    await setSetting("chatgptImages", ok ? "ok" : "fail");
    await setSetting("chatgptImagesDetail", ok ? `Model ${model} described the test image: ${text.slice(0, 120)}` : `Model answered without seeing the image: ${text.slice(0, 200)}`);
    return { ok, detail: text };
  } catch (e) {
    const msg = (e as Error).message ?? String(e);
    await setSetting("chatgptImages", "fail");
    await setSetting("chatgptImagesDetail", msg.slice(0, 300));
    return { ok: false, detail: msg };
  }
}
