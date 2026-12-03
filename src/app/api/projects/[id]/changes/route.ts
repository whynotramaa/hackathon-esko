import { handle } from "@/lib/http";
import { saveChanges } from "@/lib/project";
import { Change } from "@/lib/types";

export const PUT = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/changes">) => {
  const b = await req.json();
  await saveChanges((await ctx.params).id, Change.array().parse(b.changes), !!b.confirmed);
});
