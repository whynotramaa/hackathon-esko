import { handle } from "@/lib/http";
import { decide } from "@/lib/project";

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/rows/[rowId]">) => {
  const { id, rowId } = await ctx.params;
  const b = await req.json();
  if (!["pending", "accepted", "edited", "rejected"].includes(b.status)) throw new Error("Unknown status");
  await decide(id, decodeURIComponent(rowId), b.status, b.next ?? null, b.comment?.trim() || null);
});
