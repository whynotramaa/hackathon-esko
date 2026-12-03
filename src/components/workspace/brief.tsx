"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Ban, Check, CheckCheck, CircleHelp, History, Lock, Pencil, RotateCcw, ScanEye, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import type { Brief } from "@/lib/project";
import type { BriefRow } from "@/lib/types";
import { api } from "@/lib/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ActionButton, DrawCheck, DrawCross, EmptyState, ENTER, NumberTicker, OutcomeNotice, spring, useAction } from "@/components/motion";
import { Artwork, type Box } from "@/components/artwork";
import { cn } from "@/lib/utils";
import { AiErrorNotice } from "@/components/ai-model";
import type { Workspace } from "./types";

type Status = BriefRow["status"];
const features = tableFeatures({});
const helper = createColumnHelper<typeof features, BriefRow>();
const columns = helper.columns([
  helper.accessor("element", { header: "Element" }),
  helper.accessor("current", { header: "Current value" }),
  helper.accessor("finalNext", { header: "New value" }),
  helper.accessor("location", { header: "Location" }),
  helper.accessor("reason", { header: "Reason" }),
  helper.accessor((r) => r.source.text, { id: "source", header: "Source" }),
]);
const WIDTH: Record<string, string> = { element: "w-[13%]", current: "w-[17%]", finalNext: "w-[19%]", location: "w-[16%]", reason: "w-[17%]", source: "w-[18%]" };
const EMPTY: BriefRow[] = [];

export function BriefStep({ ws }: { ws: Workspace }) {
  const { b, id } = ws;
  const [tab, setTab] = useState<"rows" | "keep" | "review" | "notes">("rows");
  const [active, setActive] = useState(0);
  const [hover, setHover] = useState<string | null>(null);
  const [edit, setEdit] = useState<BriefRow | null>(null);
  const [reject, setReject] = useState<BriefRow | null>(null);
  const [history, setHistory] = useState<BriefRow | null>(null);
  const [flash, setFlash] = useState<Record<string, Status>>({});
  const rows = b?.rows ?? EMPTY;
  const table = useTable({ features, columns, data: rows });
  const listRef = useRef<HTMLDivElement>(null);

  const decide = async (r: BriefRow, status: Status, next: string | null = null, comment: string | null = null) => {
    try {
      await api(`/api/projects/${id}/rows/${encodeURIComponent(r.id)}`, { json: { status, next, comment } });
      setFlash((f) => ({ ...f, [r.id]: status }));
      setTimeout(() => setFlash((f) => (({ [r.id]: _, ...rest }) => rest)(f)), 900);
      await ws.reload();
      return true;
    } catch (e) {
      toast.error(status === "accepted" ? "Row not accepted" : status === "rejected" ? "Row not rejected" : "Row not updated", { description: (e as Error).message });
      return false;
    }
  };

  const acceptReady = useAction(async () => {
    const ready = rows.filter((r) => r.status === "pending" && !r.blocked);
    for (const r of ready) await api(`/api/projects/${id}/rows/${encodeURIComponent(r.id)}`, { json: { status: "accepted" } });
    await ws.reload();
    toast.success(`Accepted ${ready.length} row${ready.length === 1 ? "" : "s"}`, { description: "Blocked rows were left alone. Answer their questions or edit them." });
  });

  const review = useAction(async () => {
    await api(`/api/projects/${id}/review`, { method: "POST" });
    await ws.reload();
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (tab !== "rows" || edit || reject || history) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey || e.altKey) return;
      const r = rows[active];
      const k = e.key.toLowerCase();
      if (k === "j" || e.key === "ArrowDown") (e.preventDefault(), setActive((a) => Math.min(rows.length - 1, a + 1)));
      else if (k === "k" || e.key === "ArrowUp") (e.preventDefault(), setActive((a) => Math.max(0, a - 1)));
      else if (!r) return;
      else if (k === "a") r.blocked ? toast.warning("This row is blocked", { description: r.blocked }) : decide(r, "accepted").then((ok) => ok && setActive((a) => Math.min(rows.length - 1, a + 1)));
      else if (k === "e") (e.preventDefault(), setEdit(r));
      else if (k === "r") (e.preventDefault(), setReject(r));
      else if (k === "u") decide(r, "pending");
      else if (k === "h") setHistory(r);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-row="${active}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [active]);

  const art = ws.o.artwork;
  const focusRow = rows.find((r) => r.id === hover) ?? rows[active];
  const boxes: Box[] = useMemo(() => {
    if (tab === "keep") return (b?.doNotChange ?? []).map((d) => ({ id: d.elementId, rect: d.bbox, tone: hover === d.elementId ? "active" : "keep" }));
    return rows.map((r, i) => ({
      id: r.id,
      rect: r.highlight,
      tone: r.id === focusRow?.id ? "active" : r.status === "rejected" ? "muted" : r.blocked ? "blocked" : r.status === "accepted" || r.status === "edited" ? "done" : "change",
      label: String(i + 1),
      onClick: () => setActive(i),
    }));
  }, [rows, b, tab, hover, focusRow?.id]);

  if (!b || !art) return <EmptyState icon={<CircleHelp className="size-8" strokeWidth={1.4} />} title="The brief is not ready" body="Upload the artwork and confirm the changes first." action={<Button onClick={() => ws.go("inputs")}>Go to Inputs</Button>} />;
  if (!b.changesConfirmed) return <EmptyState icon={<Lock className="size-8" strokeWidth={1.4} />} title="Confirm the changes first" body="The brief is built from the confirmed changes, the rules and your answers." action={<Button onClick={() => ws.go("changes")}>Review changes</Button>} />;

  const c = b.counts;
  const openSuggestions = b.suggestions.filter((s) => s.status === "open");
  const TABS = [
    { id: "rows", label: "Changes", n: c.total },
    { id: "keep", label: "Do not change", n: b.doNotChange.length },
    { id: "review", label: "Review", n: openSuggestions.length },
    { id: "notes", label: "Notes", n: b.notes.length },
  ] as const;

  return (
    <div className="space-y-6">
      <div className="panel flex flex-wrap items-center gap-x-2 gap-y-3 p-2.5">
        <Stat label="Pending" value={c.pending} tone={c.pending ? "text-foreground" : "text-muted-foreground"} />
        <Stat label="Accepted" value={c.accepted} tone="text-success" />
        <Stat label="Edited" value={c.edited} tone="text-info" />
        <Stat label="Rejected" value={c.rejected} tone="text-muted-foreground" />
        <Stat label="Blocked" value={c.blocked} tone={c.blocked ? "text-warning" : "text-muted-foreground"} />
        <div className="ml-auto flex flex-wrap items-center gap-2 pr-1">
          <ActionButton variant="outline" phase={acceptReady.phase} disabled={!rows.some((r) => r.status === "pending" && !r.blocked)} busyLabel="Accepting" doneLabel="Accepted" onClick={() => acceptReady.run()}>
            <CheckCheck />
            Accept all ready
          </ActionButton>
          <Button disabled={!b.canFinalize} onClick={() => ws.go("export")}>
            {b.canFinalize ? <ShieldCheck /> : <Lock />}
            Finalise
          </Button>
        </div>
        <AnimatePresence initial={false}>
          {b.blockers.length > 0 && (
            <motion.ul initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="hint basis-full space-y-1 px-3 pb-1.5">
              {b.blockers.map((x) => <li key={x} className="flex items-center gap-1.5"><Lock className="size-3" />{x}</li>)}
            </motion.ul>
          )}
        </AnimatePresence>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,0.45fr)] 2xl:grid-cols-[minmax(0,1.4fr)_minmax(0,0.6fr)]">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1 rounded-lg bg-muted p-1" role="tablist">
              {TABS.map((t) => (
                <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={cn("relative h-9 rounded-md px-3.5 text-sm font-medium transition-colors duration-150", tab === t.id ? "text-foreground" : "text-muted-foreground hover:text-foreground")}>
                  {tab === t.id && <motion.span layoutId="brief-tab" className="absolute inset-0 rounded-md bg-card shadow-xs ring-1 ring-border" transition={spring} />}
                  <span className="relative">{t.label}</span>
                  <span className="relative ml-1.5 text-xs font-normal text-muted-foreground tabular">{t.n}</span>
                </button>
              ))}
            </div>
            {tab === "rows" && (
              <p className="hint hidden items-center gap-1 lg:flex">
                <Kbd>J</Kbd><Kbd>K</Kbd> move <Kbd>A</Kbd> accept <Kbd>E</Kbd> edit <Kbd>R</Kbd> reject <Kbd>U</Kbd> undo <Kbd>H</Kbd> history
              </p>
            )}
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={tab} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18, ease: ENTER }}>
              {tab === "rows" &&
                (rows.length === 0 ? (
                  <EmptyState icon={<CircleHelp className="size-8" strokeWidth={1.4} />} title="No rows" body="None of the confirmed changes could be placed on the artwork. Check the Notes tab, or add changes by hand." />
                ) : (
                  <div ref={listRef}>
                    <div className="hidden overflow-hidden rounded-xl border bg-card shadow-xs md:block">
                      <table className="w-full table-fixed border-collapse text-sm">
                        <thead className="bg-surface">
                          {table.getHeaderGroups().map((g) => (
                            <tr key={g.id} className="border-b">
                              <th className="w-12 py-3.5 pr-2 pl-4 text-left text-xs font-medium text-muted-foreground">#</th>
                              {g.headers.map((h) => (
                                <th key={h.id} className={cn("px-3 py-3.5 text-left text-xs font-medium text-muted-foreground", WIDTH[h.column.id])}>
                                  <table.FlexRender header={h} />
                                </th>
                              ))}
                              <th className="w-[148px] py-3.5 pr-4 pl-2 text-right text-xs font-medium text-muted-foreground">Decision</th>
                            </tr>
                          ))}
                        </thead>
                        <tbody>
                          {table.getRowModel().rows.map((tr, i) => {
                            const r = tr.original;
                            return (
                              <motion.tr
                                key={r.id}
                                data-row={i}
                                layout="position"
                                onClick={() => setActive(i)}
                                onMouseEnter={() => setHover(r.id)}
                                onMouseLeave={() => setHover(null)}
                                animate={{ backgroundColor: flash[r.id] === "accepted" ? "var(--success-soft)" : flash[r.id] === "rejected" ? "var(--danger-soft)" : "rgba(0,0,0,0)" }}
                                transition={{ duration: 0.5 }}
                                className={cn("cursor-default border-b align-top last:border-0", i === active && "outline-2 -outline-offset-2 outline-foreground", r.status === "rejected" && "text-muted-foreground")}
                              >
                                <td className="py-4 pr-2 pl-4 text-xs text-muted-foreground tabular">{i + 1}</td>
                                {tr.getAllCells().map((cell) => (
                                  <td key={cell.id} className="px-3 py-4 break-words">
                                    <Cell row={r} col={cell.column.id} />
                                  </td>
                                ))}
                                <td className="py-4 pr-4 pl-2">
                                  <Decision row={r} onAccept={() => decide(r, "accepted")} onEdit={() => setEdit(r)} onReject={() => setReject(r)} onUndo={() => decide(r, "pending")} onHistory={() => setHistory(r)} />
                                </td>
                              </motion.tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <ul className="space-y-3 md:hidden">
                      {rows.map((r, i) => (
                        <li key={r.id} data-row={i} onClick={() => setActive(i)} className={cn("space-y-3 rounded-xl border bg-card p-4 shadow-xs", i === active && "border-foreground/60")}>
                          <div className="flex items-start gap-2">
                            <span className="text-xs text-muted-foreground tabular">{i + 1}</span>
                            <div className="min-w-0 flex-1"><Cell row={r} col="element" /></div>
                          </div>
                          <dl className="grid grid-cols-[88px_1fr] gap-x-2 gap-y-1.5 text-sm">
                            {(["current", "finalNext", "location", "reason", "source"] as const).map((k) => (
                              <div key={k} className="contents">
                                <dt className="text-xs text-muted-foreground">{{ current: "Current", finalNext: "New", location: "Location", reason: "Reason", source: "Source" }[k]}</dt>
                                <dd className="min-w-0 break-words"><Cell row={r} col={k} /></dd>
                              </div>
                            ))}
                          </dl>
                          <Decision row={r} wide onAccept={() => decide(r, "accepted")} onEdit={() => setEdit(r)} onReject={() => setReject(r)} onUndo={() => decide(r, "pending")} onHistory={() => setHistory(r)} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}

              {tab === "keep" && (
                <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
                  <div className="hint border-b bg-surface px-5 py-3.5">Everything on the artwork that no row touches. The agency must leave these exactly as they are.</div>
                  <ul className="max-h-[70vh] divide-y overflow-auto">
                    {b.doNotChange.map((d) => (
                      <li key={d.elementId} onMouseEnter={() => setHover(d.elementId)} onMouseLeave={() => setHover(null)} className="grid gap-1 px-5 py-3.5 text-sm transition-colors duration-150 hover:bg-surface sm:grid-cols-[180px_1fr_120px]">
                        <span className="font-medium">{d.element}</span>
                        <span className="min-w-0 break-words text-muted-foreground">{d.text.slice(0, 220)}{d.note && <span className="mt-1 block text-xs text-warning">{d.note}</span>}</span>
                        <span className="text-xs text-muted-foreground sm:text-right">{d.panel}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {tab === "review" && (
                <div className="space-y-3">
                  <div className="well flex flex-wrap items-center gap-3 p-4">
                    <span className="flex size-9 items-center justify-center rounded-lg border bg-card"><ScanEye className="size-4 text-muted-foreground" /></span>
                    <p className="min-w-0 flex-1 text-sm text-muted-foreground">One AI pass looks for elements the rules may have missed. It can only point at elements that exist; you decide what goes in.</p>
                    <ActionButton variant="outline" phase={review.phase} busyLabel="Reviewing" doneLabel="Reviewed" onClick={() => review.run()}>Run review</ActionButton>
                  </div>
                  <AiErrorNotice title="The review did not run" error={review.error} onRetry={() => review.run()} onClose={review.clearError} />
                  {b.suggestions.length === 0 ? (
                    <p className="hint px-1">No suggestions yet. Run the review to get some, or skip it: it is optional.</p>
                  ) : (
                    <ul className="space-y-2">
                      <AnimatePresence initial={false}>
                        {b.suggestions.map((s) => {
                          const el = art.elements.find((e) => e.id === s.elementId);
                          return (
                            <motion.li key={s.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: s.status === "open" ? 1 : 0.55, y: 0 }} onMouseEnter={() => setHover(s.elementId)} onMouseLeave={() => setHover(null)} className="flex flex-wrap items-start gap-3 rounded-xl border bg-card p-4 text-sm shadow-xs">
                              <div className="min-w-0 flex-1 space-y-1">
                                <p className="font-medium">{el?.text.replace(/\s+/g, " ").slice(0, 100) ?? s.elementId}</p>
                                <p className="text-muted-foreground">{s.reason}</p>
                              </div>
                              {s.status === "open" ? (
                                <div className="flex gap-1.5">
                                  <Button size="sm" variant="ghost" onClick={async () => (await api(`/api/projects/${id}/suggestions/${s.id}`, { json: { action: "dismiss" } }), ws.reload())}>Dismiss</Button>
                                  <Button size="sm" onClick={async () => (await api(`/api/projects/${id}/suggestions/${s.id}`, { json: { action: "add" } }), await ws.reload(), toast.success("Added to the brief", { description: "It is pending. Edit it with the new value." }))}>Add to brief</Button>
                                </div>
                              ) : (
                                <span className="text-xs text-muted-foreground">{s.status === "added" ? "Added" : "Dismissed"}</span>
                              )}
                            </motion.li>
                          );
                        })}
                      </AnimatePresence>
                    </ul>
                  )}
                </div>
              )}

              {tab === "notes" && (
                <ul className="space-y-2">
                  {b.notes.length === 0 && <p className="px-1 text-sm text-muted-foreground">No notes.</p>}
                  {[...b.notes, ...art.warnings].map((n) => <li key={n} className="rounded-xl border bg-card px-4 py-3.5 text-sm shadow-xs">{n}</li>)}
                  {b.analysisLog.map((n) => <li key={n} className="hint px-1">{n}</li>)}
                </ul>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="xl:sticky xl:top-6 xl:self-start">
          <Artwork src={`/api/projects/${id}/preview?v=${art.sha256.slice(0, 8)}`} width={art.width} height={art.height} panels={art.panels} boxes={boxes} focus={tab === "rows" ? focusRow?.highlight ?? null : null} heightPx={560} onHover={(h) => tab !== "rows" && setHover(h)} />
          {tab === "rows" && focusRow && (
            <motion.div key={focusRow.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="well mt-3 space-y-1.5 p-4 text-[13px]">
              <p className="text-muted-foreground">{focusRow.location}</p>
              <p><span className="text-muted-foreground">Confidence: </span>{focusRow.confidence.level}, {focusRow.confidence.basis}</p>
              {focusRow.note && <p className="text-warning">{focusRow.note}</p>}
            </motion.div>
          )}
        </div>
      </div>

      <EditDialog row={edit} onClose={() => setEdit(null)} onSave={async (v, cm) => (await decide(edit!, "edited", v, cm)) && setEdit(null)} />
      <RejectDialog row={reject} onClose={() => setReject(null)} onSave={async (cm) => (await decide(reject!, "rejected", null, cm)) && setReject(null)} />
      <HistoryDialog row={history} onClose={() => setHistory(null)} />
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="flex items-baseline gap-2 rounded-xl px-4 py-2">
      <NumberTicker value={value} className={cn("text-2xl font-semibold tracking-tight", tone)} />
      <span className="text-[13px] text-muted-foreground">{label}</span>
    </div>
  );
}

const CONF = { high: "bg-success", medium: "bg-warning", low: "bg-destructive" } as const;

function Cell({ row: r, col }: { row: BriefRow; col: string }) {
  if (col === "element")
    return (
      <div className="space-y-1">
        <p className="font-medium">{r.element}</p>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground" title={r.confidence.basis}>
          <span className={cn("size-1.5 rounded-full", CONF[r.confidence.level])} />
          {r.confidence.level} confidence
        </p>
      </div>
    );
  if (col === "current") return <span className="text-muted-foreground">{r.current}</span>;
  if (col === "finalNext")
    return (
      <div className="space-y-1">
        <span className={cn("relative transition-colors", r.status === "rejected" && "text-muted-foreground line-through decoration-destructive/60")}>{r.finalNext}</span>
        {r.status === "edited" && <p className="text-xs text-info">Edited by you</p>}
        {r.blocked && <p className="flex items-start gap-1 text-xs text-warning"><Lock className="mt-0.5 size-3 shrink-0" />{r.blocked}</p>}
        {r.comment && <p className="text-xs text-muted-foreground italic">“{r.comment}”</p>}
      </div>
    );
  if (col === "location") return <span className="text-xs text-muted-foreground">{r.location}</span>;
  if (col === "reason") return <span className="text-[13px]">{r.reason}</span>;
  return (
    <span className="text-[13px]">
      {r.source.type === "email" ? <span className="rounded-sm bg-info-soft px-1">“{r.source.quote ?? r.source.text}”</span> : r.source.text}
    </span>
  );
}

function Decision({ row: r, wide, onAccept, onEdit, onReject, onUndo, onHistory }: { row: BriefRow; wide?: boolean; onAccept: () => void; onEdit: () => void; onReject: () => void; onUndo: () => void; onHistory: () => void }) {
  return (
    <div className={cn("flex items-center gap-1", wide ? "justify-between" : "justify-end")}>
      <AnimatePresence mode="popLayout" initial={false}>
        {r.status === "pending" ? (
          <motion.div key="actions" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={spring} className="flex gap-1">
            <Button size="icon-sm" variant="ghost" className="hover:bg-success-soft hover:text-success" disabled={!!r.blocked} onClick={(e) => (e.stopPropagation(), onAccept())} aria-label="Accept" title={r.blocked ? "Blocked" : "Accept (A)"}><Check /></Button>
            <Button size="icon-sm" variant="ghost" className="hover:bg-info-soft hover:text-info" onClick={(e) => (e.stopPropagation(), onEdit())} aria-label="Edit" title="Edit (E)"><Pencil /></Button>
            <Button size="icon-sm" variant="ghost" className="hover:bg-danger-soft hover:text-destructive" onClick={(e) => (e.stopPropagation(), onReject())} aria-label="Reject" title="Reject (R)"><X /></Button>
          </motion.div>
        ) : (
          <motion.div key={r.status} initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }} transition={spring} className="flex items-center gap-0.5">
            <span className={cn("flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium", r.status === "accepted" ? "bg-success-soft text-success" : r.status === "edited" ? "bg-info-soft text-info" : "bg-danger-soft text-destructive")}>
              {r.status === "accepted" ? <DrawCheck size={13} /> : r.status === "edited" ? <Pencil className="size-3" /> : <DrawCross size={13} />}
              {r.status === "accepted" ? "Accepted" : r.status === "edited" ? "Edited" : "Rejected"}
            </span>
            <Button size="icon-xs" variant="ghost" onClick={(e) => (e.stopPropagation(), onUndo())} aria-label="Undo decision" title="Undo (U)"><RotateCcw /></Button>
          </motion.div>
        )}
      </AnimatePresence>
      {r.history.length > 0 && <Button size="icon-xs" variant="ghost" onClick={(e) => (e.stopPropagation(), onHistory())} aria-label="History" title="History (H)"><History /></Button>}
    </div>
  );
}

function EditDialog({ row, onClose, onSave }: { row: BriefRow | null; onClose: () => void; onSave: (v: string, c: string | null) => Promise<unknown> }) {
  const [v, setV] = useState("");
  const [c, setC] = useState("");
  useEffect(() => (setV(row?.finalNext ?? ""), setC("")), [row?.id]);
  const save = useAction(() => onSave(v, c || null));
  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={(e) => (e.preventDefault(), save.run())} className="space-y-5">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold tracking-tight">Edit: {row?.element}</DialogTitle>
            <DialogDescription>Current on the artwork: {row?.current}</DialogDescription>
          </DialogHeader>
          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-muted-foreground">New value</span>
            <Textarea autoFocus value={v} onChange={(e) => setV(e.target.value)} className="min-h-24" onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && save.run()} />
          </label>
          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-muted-foreground">Comment for the history (optional)</span>
            <Input value={c} onChange={(e) => setC(e.target.value)} placeholder="Why you changed it" />
          </label>
          <OutcomeNotice outcome={save.error ? { tone: "error", title: "Not saved", detail: save.error } : null} />
          <DialogFooter>
            <ActionButton type="submit" phase={save.phase} disabled={!v.trim()} busyLabel="Saving" doneLabel="Saved">Save edit<Kbd className="ml-1 bg-background/20 text-inherit">⌘↵</Kbd></ActionButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RejectDialog({ row, onClose, onSave }: { row: BriefRow | null; onClose: () => void; onSave: (c: string | null) => Promise<unknown> }) {
  const [c, setC] = useState("");
  useEffect(() => setC(""), [row?.id]);
  const save = useAction(() => onSave(c || null));
  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={(e) => (e.preventDefault(), save.run())} className="space-y-5">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold tracking-tight">Reject this row?</DialogTitle>
            <DialogDescription>{row?.element}: “{row?.next}”. It moves out of the brief into the rejected list, and you can undo it.</DialogDescription>
          </DialogHeader>
          <Input autoFocus value={c} onChange={(e) => setC(e.target.value)} placeholder="Reason (optional)" />
          <DialogFooter>
            <ActionButton type="submit" variant="destructive" phase={save.phase} busyLabel="Rejecting" doneLabel="Rejected"><Ban />Reject row</ActionButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function HistoryDialog({ row, onClose }: { row: BriefRow | null; onClose: () => void }) {
  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold tracking-tight">History: {row?.element}</DialogTitle>
          <DialogDescription>Every decision on this row, newest first.</DialogDescription>
        </DialogHeader>
        <ol className="relative space-y-3 border-l pl-4">
          {[...(row?.history ?? [])].reverse().map((h, i) => (
            <motion.li key={h.at + i} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }} className="relative text-sm">
              <span className="absolute top-1.5 -left-[21px] size-2 rounded-full border bg-background" />
              <p className="font-medium capitalize">{h.status}</p>
              {h.next && <p className="text-muted-foreground">→ {h.next}</p>}
              {h.comment && <p className="text-muted-foreground italic">“{h.comment}”</p>}
              <p className="text-xs text-muted-foreground">{new Date(h.at).toLocaleString()}</p>
            </motion.li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );
}

