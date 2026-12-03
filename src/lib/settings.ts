import { eq } from "drizzle-orm";
import { db, settings } from "./db";
import { decrypt, encrypt } from "./secrets";

export const PROVIDERS = ["gemini", "openrouter", "chatgpt"] as const;
export type ProviderId = (typeof PROVIDERS)[number];
type KeyProvider = "gemini" | "openrouter";

export async function getSetting(key: string): Promise<string | null> {
  const r = await db.select().from(settings).where(eq(settings.key, key)).get();
  return r?.value ?? null;
}

export async function setSetting(key: string, value: string | null) {
  if (value === null) {
    await db.delete(settings).where(eq(settings.key, key));
    return;
  }
  await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
}

const ENV: Record<KeyProvider, string> = { gemini: "GEMINI_API_KEY", openrouter: "OPENROUTER_API_KEY" };

export async function getKey(p: KeyProvider): Promise<string | null> {
  const v = await getSetting(`${p}Key`);
  if (!v) return process.env[ENV[p]] ?? null;
  return decrypt(Buffer.from(v, "base64"));
}

export async function setKey(p: KeyProvider, key: string | null) {
  await setSetting(`${p}Key`, key ? Buffer.from(encrypt(key)).toString("base64") : null);
}

export const getGeminiKey = () => getKey("gemini");

export async function providerSettings() {
  const stored = await getSetting("provider");
  return {
    provider: (PROVIDERS.includes(stored as ProviderId) ? stored : "gemini") as ProviderId,
    chatgptModel: await getSetting("chatgptModel"),
    geminiModel: await getSetting("geminiModel"),
    openrouterModel: await getSetting("openrouterModel"),
    chatgptImages: ((await getSetting("chatgptImages")) ?? "unknown") as "unknown" | "ok" | "fail",
    chatgptImagesDetail: await getSetting("chatgptImagesDetail"),
    geminiAcknowledged: (await getSetting("geminiAcknowledged")) === "1",
    hasGeminiKey: !!(await getKey("gemini")),
    hasOpenrouterKey: !!(await getKey("openrouter")),
  };
}
