import { handle } from "@/lib/http";
import { chatgpt, testChatgptImages } from "@/lib/llm";
import { setSetting } from "@/lib/settings";

export const POST = handle(async (req: Request) => {
  const { action } = await req.json();
  const c = chatgpt();
  if (action === "signin") return c.signIn();
  if (action === "cancel") return c.cancelSignIn();
  if (action === "disconnect") {
    await c.disconnect();
    await setSetting("chatgptModel", null);
    return c.getSession();
  }
  if (action === "test-images") return testChatgptImages();
  throw new Error("Unknown action");
});
