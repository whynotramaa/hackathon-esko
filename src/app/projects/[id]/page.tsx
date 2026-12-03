"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, Check } from "lucide-react";
import type { Brief, Overview } from "@/lib/project";
import { api } from "@/lib/client";
import { ENTER, OutcomeNotice } from "@/components/motion";
import { ModelButton } from "@/components/ai-model";
import { InputsStep } from "@/components/workspace/inputs";
import { ChangesStep } from "@/components/workspace/changes";
import { PanelsStep } from "@/components/workspace/panels";
import { QuestionsStep } from "@/components/workspace/questions";
import { BriefStep } from "@/components/workspace/brief";
import { ExportStep } from "@/components/workspace/exports";
import { cn } from "@/lib/utils";
import type { StepId, Workspace } from "@/components/workspace/types";

const STEPS = [
  { id: "inputs", label: "Inputs", hint: "Upload the artwork, paste the email, then let the AI read it." },
  { id: "changes", label: "Changes", hint: "Check each change the AI found against the email, then confirm the list." },
  { id: "panels", label: "Panels", hint: "Name the panels of the pack, so every row can say where it sits." },
  { id: "questions", label: "Questions", hint: "Answer what the email left open. Skipped questions keep their rows blocked." },
  { id: "brief", label: "Brief", hint: "Accept, edit or reject each row. Nothing pending can be finalised." },
  { id: "export", label: "Export", hint: "Freeze a version and download the PDF, the workbook and the marked-up artwork." },
] as const;

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const search = useSearchParams();
  const [o, setO] = useState<Overview | null>(null);
  const [b, setB] = useState<Brief | null>(null);
  const [error, setError] = useState<string | null>(null);
  const step = (search.get("step") as StepId) || null;

  const reload = useCallback(async () => {
    try {
      const ov = await api<Overview>(`/api/projects/${id}`);
      setO(ov);
      setB(ov.artwork ? await api<Brief>(`/api/projects/${id}/brief`).catch(() => null) : null);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);
  useEffect(() => void reload(), [reload]);

  const done: Record<StepId, boolean> = {
    inputs: !!o?.artwork && !!o?.project.email.trim(),
    changes: !!o?.changesConfirmed,
    panels: !!o?.artwork?.panelsConfirmed,
    questions: !!b && b.questions.length > 0 && b.counts.openQuestions === 0,
    brief: !!b?.canFinalize,
    export: !!b?.versions.length,
  };
  const firstOpen = STEPS.find((s) => !done[s.id])?.id ?? "export";
  const current: StepId = step ?? firstOpen;
  const go = (s: StepId) => router.replace(`/projects/${id}?step=${s}`, { scroll: false });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target as HTMLElement)?.isContentEditable) return;
      if (e.altKey && /^[1-6]$/.test(e.key)) (e.preventDefault(), go(STEPS[Number(e.key) - 1].id));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (error && !o)
    return (
      <div className="mx-auto max-w-xl px-5 py-16">
        <OutcomeNotice outcome={{ tone: "error", title: error === "Project not found" ? "This brief does not exist" : "Could not open the brief", detail: error, next: <Link className="underline underline-offset-4" href="/">Back to all briefs</Link> }} />
      </div>
    );
  if (!o)
    return (
      <div className="mx-auto max-w-[1500px] space-y-5 px-5 py-8 sm:px-8">
        <div className="skeleton h-10 w-72 rounded-lg" />
        <div className="skeleton h-14 rounded-xl" />
        <div className="skeleton h-[520px] rounded-xl" />
      </div>
    );

  const ws: Workspace = { id, o, b, reload, go };
  const stepInfo = STEPS.find((s) => s.id === current)!;
  return (
    <div className="mx-auto max-w-[1500px] px-5 pt-7 pb-20 sm:px-8">
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <Link href="/" className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-card text-muted-foreground shadow-xs transition-[color,transform] duration-150 hover:text-foreground active:scale-[0.95]" aria-label="All briefs"><ArrowLeft className="size-[18px]" /></Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-serif text-[26px] leading-tight font-normal tracking-[-0.01em]">{o.project.name}</h1>
          <p className="hint truncate">{o.artwork?.fileName ?? "No artwork yet"}{b ? ` · ${b.project.marketName}` : ""}</p>
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <span className="hint hidden xl:inline">AI model</span>
          <ModelButton className="w-full sm:w-72" />
        </div>
      </div>
      <nav aria-label="Steps" className="-mx-5 mb-4 overflow-x-auto px-5 sm:-mx-8 sm:px-8">
        <ol className="grid min-w-[720px] grid-cols-6 gap-2">
          {STEPS.map((s, i) => {
            const active = s.id === current;
            const status = active ? "Now" : done[s.id] ? "Done" : s.id === "questions" && b && b.counts.openQuestions > 0 ? `${b.counts.openQuestions} open` : s.id === "brief" && b && b.counts.pending > 0 ? `${b.counts.pending} pending` : "To do";
            return (
              <li key={s.id}>
                <button onClick={() => go(s.id)} aria-current={active ? "step" : undefined} className="group flex w-full flex-col gap-3 rounded-lg pt-1 pb-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="relative h-1 w-full overflow-hidden rounded-[2px] bg-border">
                    <motion.span initial={false} animate={{ scaleX: active || done[s.id] ? 1 : 0 }} transition={{ duration: 0.4, ease: ENTER }} style={{ originX: 0 }} className={cn("absolute inset-0", done[s.id] && !active ? "bg-success" : "bg-foreground")} />
                  </span>
                  <span className="flex items-start gap-2.5 px-0.5">
                    <span className={cn("font-mono text-xs leading-5 tabular transition-colors", active ? "text-foreground" : "text-muted-foreground/70")}>{String(i + 1).padStart(2, "0")}</span>
                    <span className="min-w-0">
                      <span className={cn("flex items-center gap-1.5 text-[15px] leading-5 transition-colors", active ? "font-semibold text-foreground" : "text-muted-foreground group-hover:text-foreground")}>
                        {s.label}
                        {done[s.id] && !active && <Check className="size-3.5 text-success" strokeWidth={3} />}
                      </span>
                      <span className={cn("mt-0.5 block text-xs", active ? "text-foreground/70" : status.includes("open") || status.includes("pending") ? "text-warning" : "text-muted-foreground/60")}>{status}</span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <AnimatePresence mode="wait" initial={false}>
        <motion.p key={current} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="hint mb-8 px-1">
          Step {STEPS.indexOf(stepInfo) + 1} of 6. {stepInfo.hint} <span className="hidden sm:inline">Alt+1 to Alt+6 jump between steps.</span>
        </motion.p>
      </AnimatePresence>
      <AnimatePresence mode="wait">
        <motion.section key={current} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.25, ease: ENTER }}>
          {current === "inputs" && <InputsStep ws={ws} />}
          {current === "changes" && <ChangesStep ws={ws} />}
          {current === "panels" && <PanelsStep ws={ws} />}
          {current === "questions" && <QuestionsStep ws={ws} />}
          {current === "brief" && <BriefStep ws={ws} />}
          {current === "export" && <ExportStep ws={ws} />}
        </motion.section>
      </AnimatePresence>
    </div>
  );
}
