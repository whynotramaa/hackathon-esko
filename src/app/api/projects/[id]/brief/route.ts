import { handle } from "@/lib/http";
import { brief } from "@/lib/project";

export const GET = handle(async (_: Request, ctx: RouteContext<"/api/projects/[id]/brief">) => brief((await ctx.params).id));
