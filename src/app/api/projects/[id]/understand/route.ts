import { handle } from "@/lib/http";
import { understand } from "@/lib/project";

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/understand">) => understand((await ctx.params).id, new URL(req.url).searchParams.has("force")));
