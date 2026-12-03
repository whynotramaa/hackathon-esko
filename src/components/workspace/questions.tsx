"use client";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, CircleHelp, CornerDownLeft, MousePointerClick, SkipForward, Undo2 } from "lucide-react";
import type { Brief } from "@/lib/project";
import type { Rect } from "@/lib/types";
import { api } from "@/lib/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { ActionButton, DrawCheck, EmptyState, ENTER, OutcomeNotice, spring, useAction } from "@/components/motion";
import { Artwork, type Box } from "@/components/artwork";
import { cn } from "@/lib/utils";
import type { Workspace } from "./types";

type Q = Brief["questions"][number];
const TYPE = { conflict: { label: "Conflict", cls: "bg-danger-soft text-destructive" }, missing: { label: "Missing information", cls: "bg-warning-soft text-warning" }, confirm: { label: "Please confirm", cls: "bg-info-soft text-info" } } as const;

const union = (rs: Rect[]): Rect | null => (rs.length ? [Math.min(...rs.map((r) => r[0])), Math.min(...rs.map((r) => r[1])), Math.max(...rs.map((r) => r[2])), Math.max(...rs.map((r) => r[3]))] : null);

export function QuestionsStep({ ws }: { ws: Workspace }) {
  const { b, id } = ws;
  const qs = b?.questions ?? [];
  const firstOpen = Math.max(0, qs.findIndex((q) => !q.answer));
  const [idx, setIdx] = useState(firstOpen);
  const [dir, setDir] = useState(1);
  const q: Q | undefined = qs[Math.min(idx, qs.length - 1)];
  const [option, setOption] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    setOption(q?.answer?.optionId ?? null);
    setText(q?.answer?.value ?? "");
    setPicked(q?.answer?.elementId ?? null);
  }, [q?.id, q?.answer?.at]);

  const move = (to: number) => {
    setDir(to > idx ? 1 : -1);
    setIdx(Math.max(0, Math.min(qs.length - 1, to)));
  };
  const nextOpen = (after: number) => {
    const n = qs.findIndex((x, i) => i > after && !x.answer);
    return n >= 0 ? n : qs.findIndex((x) => !x.answer);
  };

  const send = useAction(async (status: "answered" | "skipped") => {
    if (!q) return;
    await api(`/api/projects/${id}/answers`, { json: { questionId: q.id, status, optionId: status === "answered" ? option : null, value: status === "answered" ? text : null, elementId: status === "answered" ? picked : null } });
    await ws.reload();
    const n = nextOpen(idx);
    setTimeout(() => (n >= 0 && n !== idx ? move(n) : undefined), 550);
  }, { resetMs: 900 });
  const clear = useAction(async () => {
    if (!q) return;
    await api(`/api/projects/${id}/answers`, { json: { questionId: q.id, clear: true } });
    await ws.reload();
  });

  const canAnswer = !!q && (!!option || (q.allowFreeText && !!text.trim()) || (q.allowElementPick && !!picked));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey || !typing) && canAnswer) return void (e.preventDefault(), send.run("answered"));
      if (typing) return;
      if (e.key === "ArrowRight" || e.key === "j") move(idx + 1);
      else if (e.key === "ArrowLeft" || e.key === "k") move(idx - 1);
      else if (e.key === "s") send.run("skipped");
      else if (/^[1-9]$/.test(e.key) && q?.options[Number(e.key) - 1]) setOption(q.options[Number(e.key) - 1].id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const art = ws.o.artwork;
  const els = useMemo(() => new Map((art?.elements ?? []).map((e) => [e.id, e])), [art]);
  const boxes: Box[] = useMemo(() => {
    if (!q || !art) return [];
    const out: Box[] = q.elementIds.map((eid, i) => els.get(eid) ?? art.panels.find((p) => p.id === eid)).filter(Boolean).map((e, i) => ({ id: `q-${e!.id}`, rect: e!.bbox, tone: "active" as const, label: q.elementIds.length > 1 ? String(i + 1) : undefined }));
    if (q.allowElementPick)
      for (const e of art.elements) if (e.kind === "text" && !q.elementIds.includes(e.id)) out.push({ id: e.id, rect: e.bbox, tone: picked === e.id ? "done" : "pick", onClick: () => (setPicked(e.id), setOption(null)) });
    return out;
  }, [q, art, els, picked]);
  const focus = union([...(q?.elementIds ?? []).map((e) => els.get(e)?.bbox ?? art?.panels.find((p) => p.id === e)?.bbox).filter((r): r is Rect => !!r), ...(picked && els.get(picked) ? [els.get(picked)!.bbox] : [])]);

  if (!b || !art) return <EmptyState icon={<CircleHelp className="size-8" strokeWidth={1.4} />} title="Nothing to ask yet" body="Upload the artwork and confirm the changes first." action={<Button onClick={() => ws.go(art ? "changes" : "inputs")}>Continue setup</Button>} />;
  if (!b.changesConfirmed) return <EmptyState icon={<CircleHelp className="size-8" strokeWidth={1.4} />} title="Confirm the changes first" body="Questions come from the confirmed changes and the rules that follow from them." action={<Button onClick={() => ws.go("changes")}>Review changes</Button>} />;
  if (!qs.length || !q) return <EmptyState icon={<DrawCheck size={36} />} title="No questions" body="Nothing in the changes conflicts with the artwork or misses information." action={<Button onClick={() => ws.go("brief")}>Open the brief<ArrowRight /></Button>} />;

  const answered = qs.filter((x) => x.answer?.status === "answered").length;
  const skipped = qs.filter((x) => x.answer?.status === "skipped").length;
  const allDone = answered + skipped === qs.length;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(360px,0.75fr)]">
      <div className="order-2 lg:order-1">
        <Artwork src={`/api/projects/${id}/preview?v=${art.sha256.slice(0, 8)}`} width={art.width} height={art.height} panels={art.panels} boxes={boxes} focus={focus} heightPx={640} />
        {q.allowElementPick && <p className="hint mt-3 flex items-center gap-1.5"><MousePointerClick className="size-3.5" />Click a dashed box on the artwork to choose that element.</p>}
      </div>

      <div className="order-1 space-y-5 lg:order-2">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[13px] text-muted-foreground">
            <span className="tabular">Question {idx + 1} of {qs.length}</span>
            <span className="tabular">{answered} answered{skipped ? ` · ${skipped} skipped` : ""}</span>
          </div>
          <div className="flex gap-1" role="tablist" aria-label="Questions">
            {qs.map((x, i) => (
              <button key={x.id} role="tab" aria-selected={i === idx} aria-label={`Question ${i + 1}${x.answer ? `, ${x.answer.status}` : ""}`} onClick={() => move(i)} className="group relative h-6 flex-1">
                <span className={cn("absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full transition-colors duration-200", x.answer?.status === "answered" ? "bg-success" : x.answer?.status === "skipped" ? "bg-warning" : "bg-muted group-hover:bg-foreground/20")} />
                {i === idx && <motion.span layoutId="q-cursor" transition={spring} className="absolute inset-x-0 top-1/2 h-3 -translate-y-1/2 rounded-full border-2 border-foreground" />}
              </button>
            ))}
          </div>
        </div>

        <div className="relative overflow-hidden">
          <AnimatePresence mode="popLayout" initial={false} custom={dir}>
            <motion.div key={q.id} custom={dir} variants={{ enter: (d: number) => ({ x: d * 40, opacity: 0 }), center: { x: 0, opacity: 1 }, exit: (d: number) => ({ x: d * -40, opacity: 0 }) }} initial="enter" animate="center" exit="exit" transition={{ duration: 0.28, ease: ENTER }} className="space-y-5 rounded-xl border bg-card p-5 shadow-xs sm:p-6">
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn("rounded-md px-2.5 py-1 text-xs font-medium", TYPE[q.type].cls)}>{TYPE[q.type].label}</span>
                <AnimatePresence>
                  {q.answer && (
                    <motion.span initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={spring} className={cn("flex items-center gap-1 rounded-md px-2 py-0.5 text-xs", q.answer.status === "answered" ? "bg-success-soft text-success" : "bg-warning-soft text-warning")}>
                      {q.answer.status === "answered" ? <DrawCheck size={12} className="text-success" /> : <SkipForward className="size-3" />}
                      {q.answer.status === "answered" ? "Answered" : "Skipped"}
                    </motion.span>
                  )}
                </AnimatePresence>
              </div>
              <div className="space-y-1.5">
                <p className="text-[17px] leading-snug font-medium tracking-tight">{q.text}</p>
                <p className="text-sm leading-relaxed text-muted-foreground">{q.why}</p>
              </div>

              {q.options.length > 0 && (
                <div role="radiogroup" aria-label="Answers" className="space-y-2">
                  {q.options.map((op, i) => {
                    const on = option === op.id;
                    return (
                      <button key={op.id} role="radio" aria-checked={on} onClick={() => (setOption(on ? null : op.id), setPicked(null))} className={cn("relative flex w-full items-start gap-3 rounded-xl border px-4 py-3.5 text-left text-sm transition-[border-color,background-color,transform] duration-150 active:scale-[0.99]", on ? "border-foreground/50 bg-surface ring-1 ring-foreground/10" : "bg-surface/60 hover:border-foreground/20 hover:bg-surface")}>
                        <span className={cn("mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px] bg-card transition-colors", on && "border-foreground")}>
                          <AnimatePresence>{on && <motion.span initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }} transition={spring} className="size-2 rounded-full bg-foreground" />}</AnimatePresence>
                        </span>
                        <span className="flex-1">{op.label}</span>
                        {i < 9 && <Kbd className="hidden sm:inline-flex">{i + 1}</Kbd>}
                      </button>
                    );
                  })}
                </div>
              )}

              {q.allowFreeText && (
                <label className="block space-y-1.5">
                  <span className="text-[13px] font-medium text-muted-foreground">{q.options.length ? "Or type your own answer" : "Your answer"}</span>
                  <Input value={text} onChange={(e) => (setText(e.target.value), e.target.value && setOption(null))} placeholder={q.freeTextLabel ?? ""} />
                </label>
              )}
              {q.allowElementPick && (
                <AnimatePresence>
                  {picked && (
                    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="flex items-center gap-2 rounded-xl border border-success/30 bg-success-soft px-4 py-2.5 text-sm">
                      <DrawCheck size={16} />
                      <span className="min-w-0 flex-1 truncate">Chosen: {els.get(picked)?.text.replace(/\s+/g, " ").slice(0, 80)}</span>
                      <Button size="xs" variant="ghost" onClick={() => setPicked(null)}>Clear</Button>
                    </motion.div>
                  )}
                </AnimatePresence>
              )}

              <OutcomeNotice outcome={send.error ? { tone: "error", title: "Your answer was not saved", detail: send.error, next: "Nothing changed in the brief. Try again." } : q.answer?.status === "skipped" ? { tone: "warning", title: "Skipped", detail: "Rows that depend on this question stay blocked until you answer it, edit them by hand, or reject them." } : null} />

              <div className="flex flex-wrap items-center gap-2 border-t pt-5">
                <Button variant="ghost" size="icon-sm" onClick={() => move(idx - 1)} disabled={idx === 0} aria-label="Previous question"><ArrowLeft /></Button>
                <Button variant="ghost" size="icon-sm" onClick={() => move(idx + 1)} disabled={idx === qs.length - 1} aria-label="Next question"><ArrowRight /></Button>
                {q.answer && <Button variant="ghost" size="sm" onClick={() => clear.run()}><Undo2 />Reopen</Button>}
                <div className="ml-auto flex gap-2">
                  <Button variant="outline" onClick={() => send.run("skipped")} disabled={send.phase === "busy"}>Skip<Kbd className="hidden sm:inline-flex">S</Kbd></Button>
                  <ActionButton phase={send.phase} disabled={!canAnswer} busyLabel="Saving" doneLabel="Saved" onClick={() => send.run("answered")}>
                    Answer<CornerDownLeft className="opacity-60" />
                  </ActionButton>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>

        {!allDone && <p className="hint px-1">Keys: 1 to 9 pick an answer, Enter saves, S skips, arrows move between questions.</p>}
        <AnimatePresence>
          {allDone && (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.35, ease: ENTER }} className="flex flex-wrap items-center gap-4 rounded-xl border border-success/30 bg-success-soft p-5">
              <DrawCheck size={26} />
              <div className="flex-1">
                <p className="font-medium">All questions handled</p>
                <p className="text-sm text-muted-foreground">{skipped ? `${skipped} skipped. Their rows stay blocked in the brief.` : "Every row in the brief has what it needs."}</p>
              </div>
              <Button onClick={() => ws.go("brief")}>Review the brief<ArrowRight /></Button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
