"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUpRight, FileText, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ActionButton, EmptyState, ENTER, OutcomeNotice, PageHeader, useAction } from "@/components/motion";
import { SketchCarton } from "@/components/sketches";
import { api } from "@/lib/client";
import { cn } from "@/lib/utils";

type Item = { id: string; name: string; market: string; updatedAt: string; artwork: string | null; versions: number };
type List = { projects: Item[]; markets: { id: string; name: string }[]; defaultMarket: string };

const ago = (iso: string) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};

export default function Home() {
  const router = useRouter();
  const [data, setData] = useState<List | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [market, setMarket] = useState("");
  const [arm, setArm] = useState<string | null>(null);
  const load = () => api<List>("/api/projects").then((d) => (setData(d), setMarket((m) => m || d.defaultMarket), setLoadError(null))).catch((e) => setLoadError(e.message));
  useEffect(() => {
    load();
    if (new URLSearchParams(location.search).has("new")) (setOpen(true), router.replace("/"));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "n" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) && !e.metaKey && !e.ctrlKey) (e.preventDefault(), setOpen(true));
    };
    const onNew = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("new-brief", onNew);
    return () => (window.removeEventListener("keydown", onKey), window.removeEventListener("new-brief", onNew));
  }, []);
  const create = useAction(async () => {
    const { id } = await api<{ id: string }>("/api/projects", { json: { name, market } });
    setTimeout(() => router.push(`/projects/${id}`), 350);
  });
  const remove = async (p: Item) => {
    setData((d) => d && { ...d, projects: d.projects.filter((x) => x.id !== p.id) });
    try {
      await api(`/api/projects/${p.id}`, { method: "DELETE" });
      toast.success(`Deleted "${p.name}"`, { description: "Its uploads, answers and exported versions were removed." });
    } catch (e) {
      toast.error("Could not delete the brief", { description: (e as Error).message });
      load();
    }
  };
  const marketName = (id: string) => data?.markets.find((m) => m.id === id)?.name ?? id;

  return (
    <div className="mx-auto max-w-6xl px-5 py-10 sm:px-10 sm:py-14">
      <PageHeader
        eyebrow="Workspace"
        title="Revision briefs"
        body="Turn a product team's change email and the current pack artwork into a brief the design agency can work from. Every row points at a real spot on the artwork."
        actions={
          <Button size="lg" onClick={() => setOpen(true)}>
            <Plus />
            New brief
          </Button>
        }
      />
      <p className="hint mt-4">Press N anywhere on this page to start one. Each brief walks through six steps, from inputs to export.</p>

      <OutcomeNotice outcome={loadError ? { tone: "error", title: "Could not load your briefs", detail: loadError, next: "Check that the local server is running, then try again.", action: { label: "Try again", onClick: load } } : null} className="mt-8" />

      <div className="mt-10">
        {!data && !loadError ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-[228px] rounded-xl" />)}</div>
        ) : data && data.projects.length === 0 ? (
          <EmptyState
            icon={<SketchCarton animate className="w-52" />}
            title="No briefs yet"
            body="Start with the change email and the artwork file. A PDF with a dieline gives the best result; outlined PDFs and images work too."
            action={<Button size="lg" onClick={() => setOpen(true)}><Plus />Create the first brief</Button>}
            hint="You will need an AI provider for the email step. Connect one in Settings first, or do it when you get there."
          />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <AnimatePresence initial={false}>
              {data?.projects.map((p, i) => (
                <motion.li
                  key={p.id}
                  layout
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i, 8) * 0.04, duration: 0.35, ease: ENTER } }}
                  exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.18 } }}
                  className="group relative"
                >
                  <Link href={`/projects/${p.id}`} className="lift flex h-full flex-col rounded-xl border bg-card p-5 shadow-xs outline-none focus-visible:ring-4 focus-visible:ring-ring/20">
                    <div className="flex items-start gap-3.5 pr-10">
                      <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border bg-surface text-muted-foreground"><FileText className="size-5" /></div>
                      <div className="min-w-0 flex-1 pt-0.5">
                        <p className="truncate text-[16px] font-medium tracking-tight">{p.name}</p>
                        <p className="hint mt-0.5">Edited {ago(p.updatedAt)}</p>
                      </div>
                    </div>
                    <dl className="well mt-5 space-y-2.5 p-4 text-[13.5px]">
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-muted-foreground">Artwork</dt>
                        <dd className={cn("truncate text-right", !p.artwork && "text-muted-foreground/70")}>{p.artwork ?? "Not uploaded"}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-muted-foreground">Market</dt>
                        <dd>{marketName(p.market)}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-muted-foreground">Versions</dt>
                        <dd className="tabular">{p.versions ? `v${p.versions}` : <span className="text-muted-foreground/70">None yet</span>}</dd>
                      </div>
                    </dl>
                    <div className="mt-4 flex items-center justify-between text-sm">
                      <span className={cn("rounded-md px-2.5 py-1 text-xs font-medium", p.versions ? "bg-success-soft text-success" : p.artwork ? "bg-info-soft text-info" : "bg-muted text-muted-foreground")}>
                        {p.versions ? "Exported" : p.artwork ? "In progress" : "Draft"}
                      </span>
                      <span className="flex items-center gap-1 text-muted-foreground transition-colors group-hover:text-foreground">
                        Open
                        <ArrowUpRight className="size-4 transition-transform duration-200 ease-(--ease-out-ui) group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                      </span>
                    </div>
                  </Link>
                  <div className="absolute top-4 right-4">
                    <Button
                      variant={arm === p.id ? "destructive" : "ghost"}
                      size={arm === p.id ? "xs" : "icon-xs"}
                      className={arm === p.id ? "" : "text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100"}
                      aria-label={arm === p.id ? `Confirm delete ${p.name}` : `Delete ${p.name}`}
                      onBlur={() => setArm(null)}
                      onClick={() => (arm === p.id ? (setArm(null), remove(p)) : setArm(p.id))}
                    >
                      <Trash2 />
                      {arm === p.id && "Delete for good"}
                    </Button>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[30rem]">
          <form onSubmit={(e) => (e.preventDefault(), create.run())} className="space-y-6">
            <DialogHeader>
              <DialogTitle className="text-xl font-semibold tracking-tight">New revision brief</DialogTitle>
              <DialogDescription className="text-[14px] leading-relaxed">Name it after the pack and the change. You can rename it later.</DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input id="name" autoFocus placeholder="Berry Crunch 600 g, new net weight" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Market</Label>
              <Select value={market} onValueChange={(v) => setMarket(String(v))}>
                <SelectTrigger className="w-full"><SelectValue>{marketName(market)}</SelectValue></SelectTrigger>
                <SelectContent>
                  {data?.markets.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="hint">Sets the labelling rules: units, price, net quantity size and placement.</p>
            </div>
            <OutcomeNotice outcome={create.error ? { tone: "error", title: "The brief was not created", detail: create.error } : null} />
            <DialogFooter className="gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <ActionButton type="submit" phase={create.phase} busyLabel="Creating" doneLabel="Created">Create brief</ActionButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
