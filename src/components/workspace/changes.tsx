"use client";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, Lock, Plus, Quote, RefreshCw, Trash2, UserPen } from "lucide-react";
import type { Change } from "@/lib/types";
import { api } from "@/lib/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ActionButton, EmptyState, ENTER, OutcomeNotice, useAction } from "@/components/motion";
import { AiErrorNotice } from "@/components/ai-model";
import { SketchCarton } from "@/components/sketches";
import { cn } from "@/lib/utils";
import type { Workspace } from "./types";

const norm = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
const human = (k: string) => k.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export function ChangesStep({ ws }: { ws: Workspace }) {
  const { o, id } = ws;
  const [list, setList] = useState<Change[]>(o.changes);
  const [hover, setHover] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const email = o.project.email;
  const inEmail = (q: string) => !!q.trim() && norm(email).includes(norm(q));

  const update = (cid: string, patch: Partial<Change>) => {
    setList((l) => l.map((c) => (c.id === cid ? { ...c, ...patch } : c)));
    setDirty(true);
  };
  const add = () => {
    const n = list.length + 1;
    setList((l) => [...l, { id: `u${Date.now().toString(36)}`, kind: o.kinds[0].id, target: "", from: null, to: null, quote: "", summary: "", source: "user", quoteVerified: true }]);
    setDirty(true);
    setTimeout(() => document.getElementById(`change-${n}`)?.querySelector("input")?.focus(), 250);
  };
  const remove = (cid: string) => (setList((l) => l.filter((c) => c.id !== cid)), setDirty(true));

  const save = useAction(async (confirmed: boolean) => {
    await api(`/api/projects/${id}/changes`, { method: "PUT", json: { changes: list.map((c) => (c.source === "user" && !c.quote ? { ...c, quote: c.summary || c.target } : c)), confirmed } });
    setDirty(false);
    await ws.reload();
    if (confirmed) setTimeout(() => ws.go("panels"), 700);
  });
  const rerun = useAction(async () => {
    const r = await api<{ changes: Change[] }>(`/api/projects/${id}/understand?force`, { method: "POST" });
    setList(r.changes);
    setDirty(false);
    await ws.reload();
  });

  const highlighted = useMemo(() => {
    const marks: { start: number; end: number; id: string }[] = [];
    for (const c of list) {
      if (c.source !== "email" || !c.quote) continue;
      const i = email.indexOf(c.quote);
      if (i >= 0) marks.push({ start: i, end: i + c.quote.length, id: c.id });
    }
    marks.sort((a, b) => a.start - b.start);
    const parts: React.ReactNode[] = [];
    let at = 0;
    for (const m of marks) {
      if (m.start < at) continue;
      parts.push(email.slice(at, m.start));
      parts.push(
        <mark key={m.id} onMouseEnter={() => setHover(m.id)} onMouseLeave={() => setHover(null)} className={cn("rounded-sm px-0.5 text-foreground transition-colors duration-150", hover === m.id ? "bg-info/30" : "bg-info-soft")}>
          {email.slice(m.start, m.end)}
        </mark>,
      );
      at = m.end;
    }
    parts.push(email.slice(at));
    return parts;
  }, [list, email, hover]);

  const bad = list.filter((c) => c.source === "email" && !inEmail(c.quote));
  const incomplete = list.filter((c) => !c.target.trim() || !c.summary.trim());

  if (!list.length)
    return (
      <EmptyState
        icon={<SketchCarton animate className="w-44" />}
        title="No changes extracted yet"
        body="Paste the email and press Read the email on the Inputs step. You can also add changes by hand."
        action={
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => ws.go("inputs")}>Go to Inputs</Button>
            <Button onClick={add}><Plus />Add a change</Button>
          </div>
        }
      />
    );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <div className="lg:sticky lg:top-6 lg:self-start">
        <div className="panel overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b bg-surface px-5 py-4">
            <p className="text-sm font-medium">The email</p>
            <p className="hint">Hover a highlight to find its change</p>
          </div>
          <pre className="max-h-[70vh] overflow-auto px-5 py-4 font-sans text-[14.5px] leading-[1.7] whitespace-pre-wrap">{highlighted}</pre>
        </div>
      </div>

      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Requested changes</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">Check each one against the email. Implied changes come later, from the rules.</p>
          </div>
          <ActionButton variant="outline" size="sm" phase={rerun.phase} busyLabel="Reading again" doneLabel="Updated" onClick={() => rerun.run()}>
            <RefreshCw />
            Read again
          </ActionButton>
        </div>
        <AiErrorNotice title="Reading the email again failed" error={rerun.error} onRetry={() => rerun.run()} onClose={rerun.clearError} />

        <ol className="space-y-3">
          <AnimatePresence initial={false}>
            {list.map((c, i) => {
              const quoteOk = c.source === "user" || inEmail(c.quote);
              return (
                <motion.li
                  key={c.id}
                  id={`change-${i + 1}`}
                  layout
                  initial={{ opacity: 0, y: 10, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, x: -24, height: 0, marginTop: 0, transition: { duration: 0.22 } }}
                  transition={{ duration: 0.3, ease: ENTER }}
                  onMouseEnter={() => setHover(c.id)}
                  onMouseLeave={() => setHover(null)}
                  className={cn("rounded-xl border bg-card p-5 shadow-xs transition-[border-color,box-shadow] duration-150", hover === c.id && "border-foreground/20 shadow-sm", !quoteOk && "border-destructive/50")}
                >
                  <div className="mb-4 flex items-center gap-2.5">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium tabular">{i + 1}</span>
                    <Select value={c.kind} onValueChange={(v) => update(c.id, { kind: String(v) })}>
                      <SelectTrigger size="sm" className="w-auto min-w-48"><SelectValue>{human(c.kind)}</SelectValue></SelectTrigger>
                      <SelectContent>{o.kinds.map((k) => <SelectItem key={k.id} value={k.id}>{human(k.id)}</SelectItem>)}</SelectContent>
                    </Select>
                    <span className={cn("ml-auto flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium", c.source === "user" ? "bg-muted text-muted-foreground" : "bg-info-soft text-info")}>
                      {c.source === "user" ? <><UserPen className="size-3" />Added by you</> : <><Quote className="size-3" />From the email</>}
                    </span>
                    <Button variant="ghost" size="icon-sm" className="hover:text-destructive" onClick={() => remove(c.id)} aria-label={`Remove change ${i + 1}`}><Trash2 /></Button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <L label="What changes"><Input value={c.target} onChange={(e) => update(c.id, { target: e.target.value })} placeholder="net quantity" /></L>
                    <L label="From"><Input value={c.from ?? ""} onChange={(e) => update(c.id, { from: e.target.value || null })} placeholder="not stated" /></L>
                    <L label="To"><Input value={c.to ?? ""} onChange={(e) => update(c.id, { to: e.target.value || null })} placeholder="not stated" /></L>
                  </div>
                  <div className="mt-3 grid gap-3">
                    <L label="Summary"><Input value={c.summary} onChange={(e) => update(c.id, { summary: e.target.value })} /></L>
                    {c.source === "email" && (
                      <L label="Quote from the email">
                        <Textarea value={c.quote} onChange={(e) => update(c.id, { quote: e.target.value })} className={cn("min-h-16 text-[13.5px]", !quoteOk && "animate-[shake_360ms] border-destructive/60")} />
                        <AnimatePresence>
                          {!quoteOk && (
                            <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="text-xs text-destructive">
                              This text is not in the email word for word. Copy it from the email on the left, or mark the change as yours by removing it and adding it again.
                            </motion.p>
                          )}
                        </AnimatePresence>
                      </L>
                    )}
                  </div>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ol>
        <div className="space-y-2">
          <Button variant="outline" size="lg" className="w-full border-dashed bg-surface shadow-none" onClick={add}><Plus />Add a change the email does not state</Button>
          <p className="hint text-center">Changes you add yourself need no quote. The brief marks them as yours.</p>
        </div>

        <OutcomeNotice
          outcome={
            save.error
              ? { tone: "error", title: "Changes not saved", detail: save.error }
              : bad.length
                ? { tone: "warning", title: `${bad.length} quote${bad.length > 1 ? "s need" : " needs"} fixing before you confirm`, detail: "Every change taken from the email must quote it exactly, so the brief can cite its source." }
                : o.changesConfirmed && !dirty
                  ? { tone: "success", title: "Changes confirmed", detail: "Editing them again sends the brief back for review." }
                  : null
          }
        />
        <motion.div layout className="sticky bottom-4 z-10 flex flex-wrap items-center justify-end gap-2 rounded-xl border bg-card/90 p-2.5 shadow-lg backdrop-blur">
          <AnimatePresence>{dirty && <motion.span initial={{ opacity: 0, x: 6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="mr-auto pl-2 text-[13px] text-muted-foreground">Unsaved edits</motion.span>}</AnimatePresence>
          <Button variant="ghost" disabled={!dirty} onClick={() => save.run(false)}>Save draft</Button>
          <ActionButton phase={save.phase} disabled={!!bad.length || !!incomplete.length} busyLabel="Confirming" doneLabel="Confirmed" onClick={() => save.run(true)} title={incomplete.length ? "Every change needs a target and a summary" : undefined}>
            {o.changesConfirmed && !dirty ? <Lock /> : null}
            Confirm {list.length} change{list.length === 1 ? "" : "s"}
            <motion.span animate={{ x: [0, 3, 0] }} transition={{ duration: 1.6, repeat: Infinity, repeatDelay: 2 }}><ArrowRight /></motion.span>
          </ActionButton>
        </motion.div>
      </div>
    </div>
  );
}

function L({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

