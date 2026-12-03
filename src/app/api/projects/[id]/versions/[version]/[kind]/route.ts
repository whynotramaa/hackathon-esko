import { file, handle } from "@/lib/http";
import { artworkBytes, getVersion, NotFound } from "@/lib/project";
import { buildXlsx } from "@/lib/export/xlsx";
import { annotate } from "@/lib/export/annotate";
import { renderPdf } from "@/lib/export/pdf";

export const GET = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/versions/[version]/[kind]">) => {
  const { id, version, kind } = await ctx.params;
  const v = Number(version);
  const { snapshot, diff, project } = await getVersion(id, v);
  const base = `${snapshot.project.name} - revision brief v${v}`;
  if (kind === "xlsx") return file(await buildXlsx(snapshot, diff), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", `${base}.xlsx`);
  if (kind === "annotated") {
    const art = project.artwork;
    if (!art || art.sha256 !== snapshot.artwork.sha256) throw new Error("The artwork was replaced after this version; the annotated file can only be made for the current artwork.");
    return file(annotate(artworkBytes(project), art.mime, snapshot), "application/pdf", `${snapshot.project.name} - annotated artwork v${v}.pdf`);
  }
  if (kind === "pdf") {
    const origin = new URL(req.url).origin;
    return file(await renderPdf(`${origin}/print/${id}/${v}`), "application/pdf", `${base}.pdf`);
  }
  throw new NotFound("Unknown export");
});
