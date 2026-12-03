import { handle } from "@/lib/http";
import { resolveSuggestion } from "@/lib/project";

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/suggestions/[sid]">) => {
  const { id, sid } = await ctx.params;
  await resolveSuggestion(id, sid, (await req.json()).action === "add" ? "add" : "dismiss");
});
