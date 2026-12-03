import type { Brief, Overview } from "@/lib/project";

export type StepId = "inputs" | "changes" | "panels" | "questions" | "brief" | "export";
export type Workspace = { id: string; o: Overview; b: Brief | null; reload: () => Promise<void>; go: (s: StepId) => void };
