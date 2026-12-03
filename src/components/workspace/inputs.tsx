"use client";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { ArrowRight, Mail, MailSearch } from "lucide-react";
import type { Overview } from "@/lib/project";
import { api } from "@/lib/client";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { ActionButton, OutcomeNotice, type Outcome, uploadWithProgress, UploadZone, type UploadState, useAction, useCycle, ENTER } from "@/components/motion";
import { Artwork } from "@/components/artwork";
import { AiErrorNotice } from "@/components/ai-model";
import { SketchDieline } from "@/components/sketches";
import type { Workspace } from "./types";

const KIND = { "pdf-vector": "Vector PDF, text read directly", "pdf-outlined": "Outlined PDF, text read by OCR", image: "Image, text read by OCR" } as const;
const ART_STEPS = ["Reading text and fonts", "Finding the dieline and panels", "Locating barcodes and graphics", "Grouping text into blocks", "Rendering the preview"];

export function InputsStep({ ws }: { ws: Workspace }) {
  const { o, id } = ws;
  const [markets, setMarkets] = useState<{ id: string; name: string }[]>([]);
  const [name, setName] = useState(o.project.name);
  const [email, setEmail] = useState(o.project.email);
  const [art, setArt] = useState<UploadState>(o.artwork ? { phase: "done", name: o.artwork.fileName, detail: summary(o) } : { phase: "idle" });
  const [spec, setSpec] = useState<UploadState>(o.spec ? { phase: "done", name: o.spec.fileName, detail: `${o.spec.fields.length} fields read` } : { phase: "idle" });
  const [artOutcome, setArtOutcome] = useState<Outcome | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const step = useCycle(ART_STEPS, art.phase === "processing", 1500);
  useEffect(() => void api<{ markets: { id: string; name: string }[] }>("/api/projects").then((d) => setMarkets(d.markets)), []);
  useEffect(() => setArt((a) => (a.phase === "processing" ? { ...a, step } : a)), [step]);

  const patch = (f: FormData) => api<Overview>(`/api/projects/${id}`, { method: "PATCH", body: f });
  const field = (k: string, v: string | Blob) => {
    const f = new FormData();
    f.set(k, v);
    return f;
  };

  const uploadArt = async (file: File) => {
    if (!/\.(pdf|png|jpe?g|tiff?|webp)$/i.test(file.name)) {
      setArt({ phase: "error", message: `"${file.name}" is not a PDF or image. Use the print PDF, or a PNG or JPG of the artwork.` });
      return;
    }
    setArtOutcome(null);
    setArt({ phase: "uploading", name: file.name, progress: 0 });
    try {
      const ov = await uploadWithProgress<Overview>(`/api/projects/${id}`, field("artwork", file), (p) => setArt(p < 1 ? { phase: "uploading", name: file.name, progress: p } : { phase: "processing", name: file.name, step: ART_STEPS[0] }));
      setArt({ phase: "done", name: file.name, detail: summary(ov) });
      const warn = ov.artwork?.warnings ?? [];
      setArtOutcome(warn.length ? { tone: "warning", title: "Artwork read, with things to check", detail: <ul className="list-disc pl-4">{warn.map((w) => <li key={w}>{w}</li>)}</ul> } : { tone: "success", title: "Artwork read", detail: summary(ov) });
      await ws.reload();
    } catch (e) {
      setArt({ phase: "error", name: file.name, message: (e as Error).message });
    }
  };

  const uploadSpec = async (file: File) => {
    setSpec({ phase: "uploading", name: file.name, progress: 0 });
    try {
      const ov = await uploadWithProgress<Overview>(`/api/projects/${id}`, field("spec", file), (p) => setSpec(p < 1 ? { phase: "uploading", name: file.name, progress: p } : { phase: "processing", name: file.name, step: "Reading the sheet" }));
      setSpec({ phase: "done", name: file.name, detail: `${ov.spec?.fields.length ?? 0} fields read. They are cross-checked against the artwork.` });
      await ws.reload();
    } catch (e) {
      setSpec({ phase: "error", name: file.name, message: (e as Error).message });
    }
  };

  const saveMeta = async (patchName: string | null, market?: string) => {
    const f = new FormData();
    if (patchName !== null) f.set("name", patchName);
    if (market) f.set("market", market);
    await patch(f);
    await ws.reload();
  };

  const read = useAction(async () => {
    if (email !== o.project.email) await patch(field("email", email));
    const r = await api<{ changes: { quoteVerified: boolean }[]; meta: { provider: string; model: string; cached: boolean } }>(`/api/projects/${id}/understand`, { method: "POST" });
    const unverified = r.changes.filter((c) => !c.quoteVerified).length;
    setOutcome({
      tone: unverified ? "warning" : "success",
      title: `Found ${r.changes.length} requested change${r.changes.length === 1 ? "" : "s"}`,
      detail: `${r.meta.cached ? "Answer reused from cache, no tokens spent" : `Read by ${r.meta.provider} (${r.meta.model})`}.${unverified ? ` ${unverified} quote${unverified > 1 ? "s do" : " does"} not match the email word for word and must be fixed.` : " Every change quotes the email word for word."}`,
    });
    await ws.reload();
    setTimeout(() => ws.go("changes"), 900);
  });

  const emailDirty = email !== o.project.email;
  const canRead = !!email.trim() && !!o.artwork;
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="space-y-8">
        <div className="grid gap-4 sm:grid-cols-[1fr_220px]">
          <div className="space-y-2">
            <Label htmlFor="pname">Brief name</Label>
            <Input id="pname" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name !== o.project.name && saveMeta(name)} />
          </div>
          <div className="space-y-2">
            <Label>Market</Label>
            <Select value={o.project.market} onValueChange={(v) => saveMeta(null, String(v))}>
              <SelectTrigger className="w-full"><SelectValue>{markets.find((m) => m.id === o.project.market)?.name ?? o.project.market}</SelectValue></SelectTrigger>
              <SelectContent>{markets.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2"><Label>Current artwork</Label><span className="hint">1 of 3</span></div>
          <UploadZone state={art} accept=".pdf,.png,.jpg,.jpeg,.tif,.tiff,.webp,application/pdf,image/*" label="Upload the artwork" hint="Print PDF with a dieline works best. Outlined PDFs and images are read with OCR." onFile={uploadArt} current={o.artwork?.fileName} />
          <OutcomeNotice outcome={artOutcome} onClose={() => setArtOutcome(null)} />
        </div>

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2"><Label>Specification sheet <span className="font-normal text-muted-foreground">(optional)</span></Label><span className="hint">2 of 3</span></div>
          <UploadZone compact state={spec} accept=".xlsx,.csv" label="Upload the content sheet" hint="XLSX or CSV. Used to fill values like the barcode and to flag where the artwork and the sheet disagree." onFile={uploadSpec} onReset={async () => (await patch(field("spec", "")), setSpec({ phase: "idle" }), ws.reload())} />
        </div>

        <div className="space-y-2">
          <div className="flex items-end justify-between gap-2">
            <Label htmlFor="email">Change request email <span className="hint ml-1 font-normal">3 of 3</span></Label>
            {emailDirty && o.changes.length > 0 && <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-xs text-warning">Saving a new email clears the extracted changes</motion.span>}
          </div>
          <Textarea id="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Paste the email from the product team, as sent." className="min-h-64 font-mono text-[13px] leading-relaxed" />
          <div className="flex flex-wrap items-center gap-2 pt-2">
            <ActionButton size="lg" phase={read.phase} disabled={!canRead} onClick={() => read.run()} busyLabel="Reading the email" doneLabel="Changes found">
              <MailSearch />
              Read the email
            </ActionButton>
            {emailDirty && <Button variant="outline" onClick={async () => (await patch(field("email", email)), ws.reload())}><Mail />Save email</Button>}
            {o.changes.length > 0 && !emailDirty && <Button variant="ghost" onClick={() => ws.go("changes")}>Review changes<ArrowRight /></Button>}
            {!o.artwork && <span className="hint">Upload the artwork first, so changes can be found on it.</span>}
            {o.artwork && !email.trim() && <span className="hint">Paste the email as sent. Quotes are checked word for word.</span>}
          </div>
          <AiErrorNotice title="The email could not be read" error={read.error} onRetry={() => read.run()} onClose={read.clearError} />
          <OutcomeNotice outcome={read.error ? null : outcome} onClose={() => setOutcome(null)} />
        </div>
      </div>
      <div className="lg:sticky lg:top-6 lg:self-start">
        {o.artwork ? (
          <motion.div initial={{ opacity: 0, scale: 0.99 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4, ease: ENTER }}>
            <Artwork key={o.artwork.sha256} src={`/api/projects/${id}/preview?v=${o.artwork.sha256.slice(0, 8)}`} width={o.artwork.width} height={o.artwork.height} panels={o.artwork.panels} showPanels heightPx={620} />
          </motion.div>
        ) : (
          <div className="well flex h-[480px] flex-col items-center justify-center gap-4 text-center">
            <SketchDieline animate className="w-56" />
            <div className="space-y-1">
              <p className="text-sm font-medium">The artwork preview appears here</p>
              <p className="hint">Panels found on the dieline are outlined once it is read.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function summary(o: Overview) {
  const a = o.artwork;
  if (!a) return "";
  const named = a.panels.filter((p) => p.source !== "page").length;
  return `${KIND[a.sourceKind]}. ${a.elements.length} elements, ${named ? `${named} panels from the dieline` : "no dieline found, mark panels on the Panels step"}${a.physicalScaleKnown ? "" : ", physical size unknown"}.`;
}
