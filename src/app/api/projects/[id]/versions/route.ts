import { handle } from "@/lib/http";
import { createVersion } from "@/lib/project";

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/versions">) => createVersion((await ctx.params).id, (await req.json()).note?.trim() || null));
