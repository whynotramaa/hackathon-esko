"use client";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, Eye, EyeOff, PenLine, Tags, TextCursorInput, Trash2 } from "lucide-react";
import type { Panel } from "@/lib/types";
import { api } from "@/lib/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ActionButton, EmptyState, ENTER, OutcomeNotice, useAction } from "@/components/motion";
import { Artwork, type Box } from "@/components/artwork";
import { cn } from "@/lib/utils";
import { AiErrorNotice } from "@/components/ai-model";
import { SketchDieline } from "@/components/sketches";
import type { Workspace } from "./types";

export function PanelsStep({ ws }: { ws: Workspace }) {
  const { o, id } = ws;
  const art = o.artwork;
  const [panels, setPanels] = useState<Panel[]>(art?.panels ?? []);
  const [drawing, setDrawing] = useState(false);
  const [showEls, setShowEls] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const mm = art?.mmPerUnit ?? 0.3528;

  const boxes: Box[] = useMemo(() => {
    if (!art || !showEls) return [];
    return art.elements.map((e) => ({ id: e.id, rect: e.bbox, tone: e.roleSource === "none" ? "muted" : "keep", label: undefined }));
  }, [art, showEls]);

  const confirm = useAction(async () => {
    const r = await api<{ relaid: boolean }>(`/api/projects/${id}/panels`, { method: "PUT", json: { panels, confirmed: true } });
    if (r.relaid || !o.analysed) await api(`/api/projects/${id}/analyze`, { method: "POST" });
    setDirty(false);
    await ws.reload();
    setTimeout(() => ws.go("questions"), 700);
  });
  const suggest = useAction(async () => {
    const r = await api<{ panels: Panel[] }>(`/api/projects/${id}/panels`, { json: { panels } });
    setPanels(r.panels);
    setDirty(true);
  });
  const analyse = useAction(async () => {
    await api(`/api/projects/${id}/analyze`, { method: "POST" });
    await ws.reload();
  });

  if (!art) return <EmptyState icon={<SketchDieline animate />} title="No artwork yet" body="Upload the artwork on the Inputs step. Panels are found from its dieline." action={<Button onClick={() => ws.go("inputs")}>Go to Inputs</Button>} />;

  const fromDieline = panels.some((p) => p.source === "dieline");
  const unnamed = panels.filter((p) => !p.name.trim());
  const set = (pid: string, patch: Partial<Panel>) => (setPanels((ps) => ps.map((p) => (p.id === pid ? { ...p, ...patch } : p))), setDirty(true));

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(320px,0.6fr)]">
      <div className="space-y-3 lg:sticky lg:top-6 lg:self-start">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant={drawing ? "default" : "outline"} size="sm" onClick={() => setDrawing((d) => !d)} aria-pressed={drawing}>
            <PenLine />
            {drawing ? "Drawing: drag on the artwork" : "Draw a panel"}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setShowEls((s) => !s)} aria-pressed={showEls}>
            {showEls ? <EyeOff /> : <Eye />}
            {showEls ? "Hide elements" : "Show detected elements"}
          </Button>
          <span className="hint ml-auto">Scroll to zoom, drag to pan</span>
        </div>
        <Artwork
          src={`/api/projects/${id}/preview?v=${art.sha256.slice(0, 8)}`}
          width={art.width}
          height={art.height}
          panels={panels}
          showPanels
          boxes={boxes}
          draw={drawing}
          focus={focus ? panels.find((p) => p.id === focus)?.bbox ?? null : null}
          heightPx={680}
          onDraw={(r) => {
            setPanels((ps) => [...ps.filter((p) => p.source !== "page"), { id: `u${Date.now().toString(36)}`, name: "", bbox: r, source: "user" }]);
            setDirty(true);
          }}
        />
      </div>

      <div className="space-y-5">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Panels</h2>
          <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
            {fromDieline ? "Found from the dieline. Check the names: every location in the brief uses them." : "No dieline was found. Draw each panel on the artwork once; the names are used in every location."}
          </p>
        </div>
        <ul className="space-y-2">
          <AnimatePresence initial={false}>
            {panels.map((p) => (
              <motion.li key={p.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 16, height: 0 }} transition={{ duration: 0.25, ease: ENTER }} onMouseEnter={() => setFocus(p.id)} onMouseLeave={() => setFocus(null)} className={cn("flex items-center gap-2.5 rounded-xl border bg-card p-2.5 shadow-xs transition-colors duration-150", focus === p.id && "border-foreground/20")}>
                <Input value={p.name} list="panel-names" onChange={(e) => set(p.id, { name: e.target.value })} placeholder="Name this panel" aria-label="Panel name" className={cn("h-9 shadow-none", !p.name.trim() && "border-warning/60")} />
                <span className="shrink-0 font-mono text-[11.5px] text-muted-foreground tabular">{Math.round((p.bbox[2] - p.bbox[0]) * mm)} × {Math.round((p.bbox[3] - p.bbox[1]) * mm)} mm</span>
                {p.source !== "page" && <Button variant="ghost" size="icon-sm" className="hover:text-destructive" onClick={() => (setPanels((ps) => ps.filter((x) => x.id !== p.id)), setDirty(true))} aria-label={`Remove ${p.name || "panel"}`}><Trash2 /></Button>}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
        <datalist id="panel-names">{o.panelNames.map((n) => <option key={n} value={n} />)}</datalist>
        <div className="flex flex-wrap items-center gap-3">
          <ActionButton variant="outline" size="sm" phase={suggest.phase} busyLabel="Naming" doneLabel="Named" onClick={() => suggest.run()}>
            <TextCursorInput />
            Suggest names
          </ActionButton>
          <span className="hint">Hover a row to find its panel on the artwork.</span>
        </div>
        <AiErrorNotice title="Names could not be suggested" error={suggest.error} onRetry={() => suggest.run()} onClose={suggest.clearError} />
        <OutcomeNotice outcome={confirm.error ? { tone: "error", title: "Panels not saved", detail: confirm.error } : null} />

        <div className="well space-y-3 p-4">
          <div className="flex items-start gap-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-card"><Tags className="size-4 text-muted-foreground" /></span>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-sm font-medium">Classify elements and describe graphics</p>
              <p className="text-[13px] leading-relaxed text-muted-foreground">Runs when you confirm panels. Text blocks the keyword rules missed go to the AI provider. Graphics go to a vision provider, or to a local image model when none can take images, so imagery of a removed ingredient is still found. Answers are cached.</p>
            </div>
          </div>
          {o.analysis.log.length > 0 && <ul className="hint space-y-0.5 pl-11">{o.analysis.log.map((l) => <li key={l}>{l}</li>)}</ul>}
          <AiErrorNotice title="Analysis failed" error={analyse.error} onRetry={() => analyse.run()} onClose={analyse.clearError} />
          <OutcomeNotice outcome={analyse.error ? null : o.analysis.errors.length ? { tone: "warning", title: "Part of the analysis did not run", detail: <ul className="list-disc space-y-1 pl-4">{o.analysis.errors.map((e) => <li key={e}>{e}</li>)}</ul>, next: "The brief still works; rows that depend on it are marked with lower confidence." } : o.analysed ? { tone: "success", title: "Elements classified" } : null} />
          <div className="pl-11">
            <ActionButton size="sm" variant={o.analysed ? "outline" : "default"} phase={analyse.phase} busyLabel="Analysing" doneLabel="Analysed" onClick={() => analyse.run()}>
              {o.analysed ? "Run again" : "Analyse elements"}
            </ActionButton>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          {unnamed.length > 0 && <span className="mr-auto text-[13px] text-warning">{unnamed.length} panel{unnamed.length > 1 ? "s" : ""} without a name</span>}
          <ActionButton phase={confirm.phase} disabled={!!unnamed.length || !panels.length} busyLabel={o.analysed && !dirty ? "Saving" : "Saving and analysing"} doneLabel={art.panelsConfirmed && !dirty ? "Confirmed" : "Saved"} onClick={() => confirm.run()}>
            Confirm panels
            <ArrowRight />
          </ActionButton>
        </div>
      </div>
    </div>
  );
}
