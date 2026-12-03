import { handle } from "@/lib/http";
import { PROVIDERS, providerSettings, setKey, setSetting } from "@/lib/settings";
import { chatgpt, checkOpenrouterKey, listGeminiModels } from "@/lib/llm";
import { keyringAvailable } from "@/lib/secrets";

async function state() {
  let session = null;
  try {
    session = await chatgpt().getSession();
  } catch (e) {
    session = { status: "disconnected", sharing: false, error: { message: (e as Error).message } };
  }
  return { ...(await providerSettings()), chatgpt: session, keyring: keyringAvailable() };
}

export const GET = handle(state);
export const PUT = handle(async (req: Request) => {
  const b = await req.json();
  if (PROVIDERS.includes(b.provider)) await setSetting("provider", b.provider);
  for (const k of ["chatgptModel", "geminiModel", "openrouterModel"]) if (k in b) await setSetting(k, b[k] || null);
  if ("geminiAcknowledged" in b) await setSetting("geminiAcknowledged", b.geminiAcknowledged ? "1" : null);
  if ("geminiKey" in b) {
    const key = typeof b.geminiKey === "string" ? b.geminiKey.trim() : "";
    if (key) {
      const models = await listGeminiModels(key).catch((e) => {
        throw new Error(`Gemini rejected the key: ${(e as Error).message}`);
      });
      if (!models.length) throw new Error("The key works but no models support text generation.");
    }
    await setKey("gemini", key || null);
    await setSetting("geminiModel", null);
  }
  if ("openrouterKey" in b) {
    const key = typeof b.openrouterKey === "string" ? b.openrouterKey.trim() : "";
    if (key) await checkOpenrouterKey(key);
    await setKey("openrouter", key || null);
    await setSetting("openrouterModel", null);
  }
  return state();
});
