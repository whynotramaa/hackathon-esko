import { handle } from "@/lib/http";
import { readConfigText, writeConfigText, type ConfigName } from "@/lib/config";

export const GET = handle(async (_: Request, ctx: RouteContext<"/api/settings/config/[name]">) => ({ text: readConfigText((await ctx.params).name as ConfigName) }));
export const PUT = handle(async (req: Request, ctx: RouteContext<"/api/settings/config/[name]">) => {
  writeConfigText((await ctx.params).name as ConfigName, (await req.json()).text);
});
