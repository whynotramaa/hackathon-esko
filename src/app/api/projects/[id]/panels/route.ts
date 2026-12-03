import { handle } from "@/lib/http";
import { overview, savePanels, suggestPanelNames } from "@/lib/project";
import { Panel } from "@/lib/types";

export const PUT = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/panels">) => {
  const b = await req.json();
  return savePanels((await ctx.params).id, Panel.array().parse(b.panels), !!b.confirmed);
});
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/panels">) => {
  const o = await overview((await ctx.params).id);
  if (!o.artwork) throw new Error("Upload the artwork first.");
  return { panels: suggestPanelNames(o.artwork, Panel.array().parse((await req.json()).panels)) };
});
