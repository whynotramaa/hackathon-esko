import { handle } from "@/lib/http";
import { deleteProject, overview, setInputs } from "@/lib/project";

export const GET = handle(async (_: Request, ctx: RouteContext<"/api/projects/[id]">) => overview((await ctx.params).id));
export const DELETE = handle(async (_: Request, ctx: RouteContext<"/api/projects/[id]">) => deleteProject((await ctx.params).id));
export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]">) => {
  const { id } = await ctx.params;
  const f = await req.formData();
  const art = f.get("artwork");
  const spec = f.get("spec");
  await setInputs(id, {
    name: f.has("name") ? String(f.get("name")) : undefined,
    market: f.has("market") ? String(f.get("market")) : undefined,
    email: f.has("email") ? String(f.get("email")) : undefined,
    artwork: art instanceof File ? { bytes: new Uint8Array(await art.arrayBuffer()), name: art.name, mime: art.type } : undefined,
    spec: spec instanceof File ? { bytes: new Uint8Array(await spec.arrayBuffer()), name: spec.name } : spec === "" ? null : undefined,
  });
  return overview(id);
});
