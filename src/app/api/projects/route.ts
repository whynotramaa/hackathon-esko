import { handle } from "@/lib/http";
import { createProject, listProjects } from "@/lib/project";
import { config } from "@/lib/config";

export const GET = handle(async () => ({ projects: await listProjects(), markets: Object.entries(config().markets).map(([id, m]) => ({ id, name: m.name })), defaultMarket: config().app.market }));
export const POST = handle(async (req: Request) => {
  const b = await req.json();
  return { id: await createProject(String(b.name ?? ""), b.market) };
});
