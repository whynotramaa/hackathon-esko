import { handle } from "@/lib/http";
import { analyze } from "@/lib/project";

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/analyze">) => analyze((await ctx.params).id, new URL(req.url).searchParams.has("force")));
