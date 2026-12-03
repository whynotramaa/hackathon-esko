import { readFileSync, existsSync } from "node:fs";
import { file, handle } from "@/lib/http";
import { previewPath, NotFound } from "@/lib/project";

export const GET = handle(async (_: Request, ctx: RouteContext<"/api/projects/[id]/preview">) => {
  const p = previewPath((await ctx.params).id);
  if (!existsSync(p)) throw new NotFound("No preview");
  return file(new Uint8Array(readFileSync(p)), "image/png");
});
