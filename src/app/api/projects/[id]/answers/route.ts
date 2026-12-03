import { handle } from "@/lib/http";
import { setAnswer } from "@/lib/project";

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/projects/[id]/answers">) => {
  const b = await req.json();
  const id = (await ctx.params).id;
  if (b.clear) return setAnswer(id, { questionId: String(b.questionId), clear: true });
  await setAnswer(id, {
    questionId: String(b.questionId),
    status: b.status === "skipped" ? "skipped" : "answered",
    optionId: b.optionId ?? null,
    value: typeof b.value === "string" && b.value.trim() ? b.value.trim() : null,
    elementId: b.elementId ?? null,
  });
});
