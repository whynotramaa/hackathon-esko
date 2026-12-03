"use client";
import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronsUpDown, ImageOff, RotateCcw, Search, SlidersHorizontal } from "lucide-react";
import { api } from "@/lib/client";
import { Button, buttonVariants } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DrawCross, ENTER, spring } from "@/components/motion";
import { cn } from "@/lib/utils";

export type ProviderId = "gemini" | "openrouter" | "chatgpt";
export const PROVIDERS: { id: ProviderId; name: string; note: string }[] = [
  { id: "gemini", name: "Gemini", note: "Your Google AI Studio key" },
  { id: "openrouter", name: "OpenRouter", note: "One key, hundreds of models" },
  { id: "chatgpt", name: "ChatGPT", note: "Your ChatGPT plan" },
];
export type ModelInfo = { id: string; name: string; images?: boolean };
export type AiState = {
  provider: ProviderId;
  chatgptModel: string | null;
  geminiModel: string | null;
  openrouterModel: string | null;
  chatgptImages: "unknown" | "ok" | "fail";
  chatgptImagesDetail: string | null;
  geminiAcknowledged: boolean;
  hasGeminiKey: boolean;
  hasOpenrouterKey: boolean;
  keyring: boolean;
  chatgpt: { status: string; sharing: boolean; identity?: { email?: string; name?: string }; error?: { message: string } } | null;
};
type Snap = { s: AiState | null; models: Record<ProviderId, ModelInfo[]>; error: string | null; loadingModels: boolean };

let snap: Snap = { s: null, models: { gemini: [], openrouter: [], chatgpt: [] }, error: null, loadingModels: false };
let started = false;
const subs = new Set<() => void>();
const set = (p: Partial<Snap>) => ((snap = { ...snap, ...p }), subs.forEach((f) => f()));

export async function refreshAi() {
  try {
    set({ s: await api<AiState>("/api/settings"), error: null, loadingModels: true });
    set({ models: await api<Snap["models"]>("/api/settings/models"), loadingModels: false });
  } catch (e) {
    set({ error: (e as Error).message, loadingModels: false });
  }
}

export async function updateAi(body: Record<string, unknown>) {
  set({ s: await api<AiState>("/api/settings", { method: "PUT", json: body }) });
  if (Object.keys(body).some((k) => k.endsWith("Key"))) await refreshAi();
}

export function useAi() {
  const v = useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => snap,
    () => snap,
  );
  useEffect(() => {
    if (!started) (started = true), refreshAi();
  }, []);
  return v;
}

export const connected = (s: AiState, p: ProviderId) => (p === "gemini" ? s.hasGeminiKey : p === "openrouter" ? s.hasOpenrouterKey : s.chatgpt?.status === "connected" && !!s.chatgpt.sharing);
export const modelOf = (s: AiState, p: ProviderId) => ({ gemini: s.geminiModel, openrouter: s.openrouterModel, chatgpt: s.chatgptModel })[p];
const nameOf = (p: ProviderId) => PROVIDERS.find((x) => x.id === p)!.name;

export function ModelPicker({ onPicked, className, only }: { onPicked?: () => void; className?: string; only?: ProviderId }) {
  const { s, models, loadingModels } = useAi();
  const [view, setView] = useState<ProviderId | null>(null);
  const [q, setQ] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const p = only ?? view ?? s?.provider ?? "gemini";
  const list = models[p];
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? list.filter((m) => m.id.toLowerCase().includes(t) || m.name.toLowerCase().includes(t)) : list;
  }, [list, q]);
  if (!s) return <div className={cn("skeleton h-48 rounded-lg", className)} />;
  const current = modelOf(s, p);
  const pick = async (id: string) => {
    setSaving(id);
    try {
      await updateAi(only ? { [`${p}Model`]: id } : { [`${p}Model`]: id, provider: p });
      onPicked?.();
    } finally {
      setSaving(null);
    }
  };
  return (
    <div className={cn("space-y-3", className)}>
      <div className={cn("flex rounded-lg bg-muted p-1", only && "hidden")} role="tablist" aria-label="Provider">
        {PROVIDERS.map((x) => (
          <button
            key={x.id}
            role="tab"
            aria-selected={p === x.id}
            onClick={() => (setView(x.id), setQ(""))}
            className={cn("relative flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[13px] font-medium transition-colors duration-150", p === x.id ? "text-foreground" : "text-muted-foreground hover:text-foreground")}
          >
            {p === x.id && <motion.span layoutId="picker-tab" transition={spring} className="absolute inset-0 rounded-md bg-card shadow-xs" />}
            <span className={cn("relative size-1.5 rounded-full", connected(s, x.id) ? "bg-success" : "bg-foreground/20")} />
            <span className="relative">{x.name}</span>
          </button>
        ))}
      </div>
      {!connected(s, p) ? (
        <div className="well flex flex-col items-start gap-3 p-4">
          <p className="text-sm">{nameOf(p)} is not connected yet.</p>
          <p className="hint -mt-2">{p === "chatgpt" ? "Sign in with ChatGPT on the Settings page." : `Paste a ${nameOf(p)} API key on the Settings page.`}</p>
          <Link href="/settings" className={buttonVariants({ size: "xs", variant: "outline" })}>Open Settings</Link>
        </div>
      ) : (
        <>
          {list.length > 6 && (
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${list.length} models`} className="h-10 w-full rounded-lg border-2 border-transparent bg-muted pr-3 pl-9 text-sm outline-none transition-[border-color,background-color] placeholder:text-muted-foreground/70 focus:border-foreground focus:bg-card" />
            </div>
          )}
          <div className="-mx-1 max-h-64 overflow-y-auto px-1" role="listbox" aria-label={`${nameOf(p)} models`}>
            {loadingModels && !list.length ? (
              <div className="space-y-1.5">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-9 rounded-md" />)}</div>
            ) : shown.length === 0 ? (
              <p className="hint px-2 py-3">{list.length ? "No model matches that search." : "The provider listed no models. Check the key on the Settings page."}</p>
            ) : (
              shown.map((m) => (
                <button
                  key={m.id}
                  role="option"
                  aria-selected={current === m.id}
                  onClick={() => pick(m.id)}
                  className={cn("flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors duration-100 hover:bg-foreground/[0.045]", current === m.id && "bg-foreground/[0.045]")}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{m.name}</span>
                    <span className="block truncate font-mono text-[11px] text-muted-foreground/80">{m.id}</span>
                  </span>
                  {m.images === false && <ImageOff className="size-3.5 shrink-0 text-muted-foreground/60" aria-label="Text only" />}
                  <span className="flex size-4 shrink-0 items-center justify-center">
                    {saving === m.id ? <span className="size-3 animate-spin rounded-full border-2 border-foreground/20 border-t-foreground" /> : current === m.id ? <Check className="size-4 text-foreground" /> : null}
                  </span>
                </button>
              ))
            )}
          </div>
          <p className="hint border-t border-hairline pt-2.5">
            {!current ? `Pick a model to use ${nameOf(p)}. Nothing is chosen for you.` : only ? "Saved. Change it here or from any brief." : `${nameOf(p)} runs first. The next connected provider takes over if it fails.`}
            {p === "openrouter" && " Models marked with a crossed image cannot read the artwork."}
          </p>
        </>
      )}
    </div>
  );
}

export function ModelButton({ className, side = "bottom", align = "end" }: { className?: string; side?: "top" | "bottom" | "right"; align?: "start" | "end" | "center" }) {
  const { s } = useAi();
  const [open, setOpen] = useState(false);
  const model = s ? modelOf(s, s.provider) : null;
  const ready = !!s && connected(s, s.provider) && !!model;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            className={cn(
              "group flex h-10 min-w-0 items-center gap-2.5 rounded-lg border bg-card pr-2.5 pl-3 text-left text-sm shadow-xs transition-[border-color,transform] duration-150 ease-(--ease-out-ui) hover:border-foreground/15 active:scale-[0.98]",
              className,
            )}
          />
        }
      >
        <span className={cn("size-2 shrink-0 rounded-full", ready ? "bg-success" : "bg-foreground/25")} />
        <span className="min-w-0 flex-1 truncate">
          {!s ? "Loading" : ready ? <><span className="text-muted-foreground">{nameOf(s.provider)}</span> <span className="font-medium">{model}</span></> : connected(s, s.provider) ? "Choose a model" : "Choose an AI provider"}
        </span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent side={side} align={align} sideOffset={8} className="w-[22rem] p-4">
        <div className="space-y-0.5">
          <p className="font-medium">AI model</p>
          <p className="hint">Used for reading the email, naming panels and the review pass.</p>
        </div>
        <ModelPicker onPicked={() => setTimeout(() => setOpen(false), 250)} />
      </PopoverContent>
    </Popover>
  );
}

export function AiErrorNotice({ title, error, onRetry, onClose, className }: { title: string; error: string | null; onRetry?: () => void; onClose?: () => void; className?: string }) {
  const [pick, setPick] = useState(false);
  return (
    <AnimatePresence initial={false}>
      {error && (
        <motion.div role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.26, ease: ENTER }} className={cn("overflow-hidden", className)}>
          <div className="rounded-xl border border-destructive/25 bg-danger-soft p-4">
            <div className="flex gap-3">
              <DrawCross size={20} className="mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-medium">{title}</p>
                <p className="text-sm break-words text-muted-foreground">{error}</p>
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button size="xs" variant="outline" onClick={() => setPick((v) => !v)} aria-expanded={pick}>
                    <SlidersHorizontal />
                    {pick ? "Hide models" : "Change model"}
                  </Button>
                  {onRetry && (
                    <Button size="xs" variant="ghost" onClick={onRetry}>
                      <RotateCcw />
                      Try again
                    </Button>
                  )}
                  {onClose && <Button size="xs" variant="ghost" className="ml-auto text-muted-foreground" onClick={onClose}>Dismiss</Button>}
                </div>
              </div>
            </div>
            <AnimatePresence initial={false}>
              {pick && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.24, ease: ENTER }} className="overflow-hidden">
                  <div className="mt-4 rounded-lg border bg-card p-3.5">
                    <ModelPicker onPicked={() => setPick(false)} />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
