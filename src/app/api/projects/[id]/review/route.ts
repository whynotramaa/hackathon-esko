import { handle } from "@/lib/http";
import { runReview } from "@/lib/project";

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/review">) => ({ suggestions: await runReview((await ctx.params).id, new URL(req.url).searchParams.has("force")) }));
