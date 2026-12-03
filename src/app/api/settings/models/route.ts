import { handle } from "@/lib/http";
import { listChatgptModels, listGeminiModels, listOpenrouterModels } from "@/lib/llm";

export const GET = handle(async () => {
  const [gemini, openrouter, chatgpt] = await Promise.all([listGeminiModels().catch(() => []), listOpenrouterModels().catch(() => []), listChatgptModels().catch(() => [])]);
  return { gemini, openrouter, chatgpt };
});
