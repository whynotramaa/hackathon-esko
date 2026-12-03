"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { FileSpreadsheet, FileText, ImageIcon, Lock, Package } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client";
import type { VersionDiff } from "@/lib/project";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ActionButton, DrawCheck, EmptyState, ENTER, OutcomeNotice, spring, useAction } from "@/components/motion";
import type { Workspace } from "./types";

async function download(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `Export failed (${r.status})`);
  const name = decodeURIComponent(/filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "export");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await r.blob());
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return name;
}

export function ExportStep({ ws }: { ws: Workspace }) {
  const { b, id } = ws;
  const [note, setNote] = useState("");
  const [fresh, setFresh] = useState<number | null>(null);
  const create = useAction(async () => {
    const r = await api<{ version: number }>(`/api/projects/${id}/versions`, { json: { note } });
    setNote("");
    setFresh(r.version);
    await ws.reload();
  }, { resetMs: 2200 });

  if (!b) return <EmptyState icon={<Package className="size-8" strokeWidth={1.4} />} title="Nothing to export yet" body="Finish the brief first." action={<Button onClick={() => ws.go("inputs")}>Go to Inputs</Button>} />;
  const latest = b.versions[0];

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="panel space-y-5 p-6 sm:p-7">
        <div>
          <h2 className="text-lg tracking-tight">Export a new version</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Each export freezes the brief as it is now. A later version shows what changed since the one before it, so the agency sees only the difference.</p>
        </div>
        <AnimatePresence mode="wait" initial={false}>
          {b.canFinalize ? (
            <motion.form key="ok" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onSubmit={(e) => (e.preventDefault(), create.run())} className="flex flex-col gap-2 sm:flex-row">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={latest ? "What changed, e.g. barcode from GS1 added" : "Note for this version (optional)"} />
              <ActionButton type="submit" size="lg" phase={create.phase} busyLabel="Freezing the brief" doneLabel={`Version ${fresh ?? ""} ready`}>Create v{(latest?.version ?? 0) + 1}</ActionButton>
            </motion.form>
          ) : (
            <motion.div key="blocked" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-2">
              <OutcomeNotice outcome={{ tone: "warning", title: "The brief cannot be finalised yet", detail: <ul className="space-y-0.5">{b.blockers.map((x) => <li key={x} className="flex items-center gap-1.5"><Lock className="size-3" />{x}</li>)}</ul> }} />
              <Button variant="outline" onClick={() => ws.go("brief")}>Back to the brief</Button>
            </motion.div>
          )}
        </AnimatePresence>
        {b.canFinalize && <p className="hint -mt-2">The note travels with the version, so the agency knows why it changed.</p>}
        <OutcomeNotice outcome={create.error ? { tone: "error", title: "No version was created", detail: create.error } : null} onClose={create.clearError} />
      </div>

      {b.versions.length === 0 ? (
        <EmptyState icon={<Package className="size-8" strokeWidth={1.4} />} title="No versions yet" body="Your first export appears here with its PDF brief, spreadsheet and annotated artwork." />
      ) : (
        <ol className="space-y-3">
          <AnimatePresence initial={false}>
            {b.versions.map((v) => (
              <motion.li key={v.version} layout initial={{ opacity: 0, y: -10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.4, ease: ENTER }} className="panel p-5">
                <div className="flex flex-wrap items-center gap-3">
                  <motion.span initial={fresh === v.version ? { scale: 0.4 } : false} animate={{ scale: 1 }} transition={spring} className="flex size-11 items-center justify-center rounded-lg bg-muted font-mono text-sm font-semibold tabular">
                    {fresh === v.version ? <DrawCheck size={20} /> : `v${v.version}`}
                  </motion.span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">Version {v.version}{v.note ? `: ${v.note}` : ""}</p>
                    <p className="hint">{new Date(v.createdAt).toLocaleString()}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Dl label="PDF brief" icon={<FileText />} url={`/api/projects/${id}/versions/${v.version}/pdf`} busy="Rendering" />
                    <Dl label="XLSX" icon={<FileSpreadsheet />} url={`/api/projects/${id}/versions/${v.version}/xlsx`} busy="Building" />
                    <Dl label="Annotated artwork" icon={<ImageIcon />} url={`/api/projects/${id}/versions/${v.version}/annotated`} busy="Marking up" />
                  </div>
                </div>
                <Diff d={v.diff} />
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
      )}
    </div>
  );
}

function Dl({ label, icon, url, busy }: { label: string; icon: React.ReactNode; url: string; busy: string }) {
  const a = useAction(async () => {
    const name = await download(url);
    toast.success("Downloaded", { description: name });
  });
  return (
    <span className="contents">
      <ActionButton size="sm" variant="outline" phase={a.phase} busyLabel={busy} doneLabel="Saved" failLabel="Failed" onClick={() => a.run()}>{icon}{label}</ActionButton>
      {a.error && <span className="sr-only" role="alert">{a.error}</span>}
      {a.phase === "fail" && a.error && toastOnce(a.error, label)}
    </span>
  );
}

const shown = new Set<string>();
function toastOnce(error: string, label: string) {
  const key = `${label}:${error}`;
  if (!shown.has(key)) {
    shown.add(key);
    setTimeout(() => (toast.error(`${label} export failed`, { description: error }), setTimeout(() => shown.delete(key), 4000)));
  }
  return null;
}

function Diff({ d }: { d: VersionDiff }) {
  if (!d.base) return <p className="hint mt-4">First version. Later versions list what changed since this one.</p>;
  if (!d.added.length && !d.removed.length && !d.changed.length) return <p className="hint mt-4">Same rows as v{d.base}.</p>;
  return (
    <div className="mt-4 space-y-2 border-t pt-4 text-sm">
      <p className="hint">Since v{d.base}: {d.added.length} added, {d.changed.length} changed, {d.removed.length} removed</p>
      {d.changed.map((c) => (
        <div key={c.id} className="grid gap-1 rounded-lg bg-surface p-3 sm:grid-cols-[140px_1fr]">
          <span className="font-medium">{c.element}</span>
          <span className="min-w-0 break-words">
            <span className="text-muted-foreground line-through">{c.before}</span>
            <span className="mx-1.5 text-muted-foreground">→</span>
            <span className="rounded-sm bg-success-soft px-1">{c.after}</span>
          </span>
        </div>
      ))}
    </div>
  );
}
