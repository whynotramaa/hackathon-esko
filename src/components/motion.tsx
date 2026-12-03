"use client";
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, FileUp, Loader2, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const EASE = [0.23, 1, 0.32, 1] as const;
export const ENTER = [0.23, 1, 0.32, 1] as const;
export const spring = { type: "spring", duration: 0.4, bounce: 0.12 } as const;

export function MotionRoot({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user" transition={{ duration: 0.2, ease: EASE }}>{children}</MotionConfig>;
}

export function DrawCheck({ className, size = 20 }: { className?: string; size?: number }) {
  return (
    <motion.svg viewBox="0 0 24 24" width={size} height={size} className={cn("text-success", className)} initial="hidden" animate="shown" aria-hidden>
      <motion.circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="1.5" variants={{ hidden: { pathLength: 0, opacity: 0 }, shown: { pathLength: 1, opacity: 1 } }} transition={{ duration: 0.35, ease: ENTER }} />
      <motion.path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" variants={{ hidden: { pathLength: 0 }, shown: { pathLength: 1 } }} transition={{ duration: 0.3, delay: 0.22, ease: ENTER }} />
    </motion.svg>
  );
}

export function DrawCross({ className, size = 20 }: { className?: string; size?: number }) {
  return (
    <motion.svg viewBox="0 0 24 24" width={size} height={size} className={cn("text-destructive", className)} initial="hidden" animate="shown" style={{ animation: "shake 360ms 300ms" }} aria-hidden>
      <motion.circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="1.5" variants={{ hidden: { pathLength: 0 }, shown: { pathLength: 1 } }} transition={{ duration: 0.3, ease: ENTER }} />
      <motion.path d="M9 9l6 6M15 9l-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" variants={{ hidden: { pathLength: 0 }, shown: { pathLength: 1 } }} transition={{ duration: 0.25, delay: 0.2 }} />
    </motion.svg>
  );
}

export type Phase = "idle" | "busy" | "done" | "fail";

export function useAction<A extends unknown[], R>(fn: (...a: A) => Promise<R>, { resetMs = 1600 } = {}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const run = useCallback(
    async (...a: A): Promise<R | undefined> => {
      if (timer.current) clearTimeout(timer.current);
      setPhase("busy");
      setError(null);
      try {
        const r = await fn(...a);
        setPhase("done");
        timer.current = setTimeout(() => setPhase("idle"), resetMs);
        return r;
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setPhase("fail");
        timer.current = setTimeout(() => setPhase("idle"), resetMs + 1200);
        return undefined;
      }
    },
    [fn, resetMs],
  );
  return { phase, error, run, clearError: () => setError(null) };
}

type ActionButtonProps = React.ComponentProps<typeof Button> & { phase: Phase; busyLabel?: string; doneLabel?: string; failLabel?: string };

export function ActionButton({ phase, busyLabel, doneLabel = "Done", failLabel = "Failed", children, className, disabled, ...rest }: ActionButtonProps) {
  const content =
    phase === "busy" ? (
      <span className="flex items-center gap-1.5"><Loader2 className="size-4 animate-spin" />{busyLabel ?? children}</span>
    ) : phase === "done" ? (
      <span className="flex items-center gap-1.5"><Check className="size-4" />{doneLabel}</span>
    ) : phase === "fail" ? (
      <span className="flex items-center gap-1.5"><X className="size-4" />{failLabel}</span>
    ) : (
      <span className="flex items-center gap-1.5">{children}</span>
    );
  return (
    <Button
      {...rest}
      disabled={disabled || phase === "busy"}
      aria-busy={phase === "busy"}
      className={cn(
        "overflow-hidden",
        phase === "done" && "bg-success text-white hover:bg-success",
        phase === "fail" && "animate-[shake_360ms] bg-destructive text-white hover:bg-destructive",
        className,
      )}
    >
      <motion.span layout="size" className="relative flex items-center justify-center" transition={spring}>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span key={phase} initial={{ y: 10, opacity: 0, filter: "blur(2px)" }} animate={{ y: 0, opacity: 1, filter: "blur(0px)" }} exit={{ y: -10, opacity: 0, filter: "blur(2px)" }} transition={{ duration: 0.18, ease: EASE }}>
            {content}
          </motion.span>
        </AnimatePresence>
      </motion.span>
    </Button>
  );
}

export type Outcome = { tone: "success" | "error" | "warning" | "info"; title: string; detail?: React.ReactNode; next?: React.ReactNode; action?: { label: string; onClick: () => void } };

export function OutcomeNotice({ outcome, onClose, className }: { outcome: Outcome | null; onClose?: () => void; className?: string }) {
  return (
    <AnimatePresence initial={false}>
      {outcome && (
        <motion.div
          key={outcome.title}
          role={outcome.tone === "error" ? "alert" : "status"}
          initial={{ opacity: 0, height: 0, y: -4 }}
          animate={{ opacity: 1, height: "auto", y: 0 }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.24, ease: ENTER }}
          className={cn("overflow-hidden", className)}
        >
          <div
            className={cn(
              "flex gap-3 rounded-xl border p-4 text-sm",
              outcome.tone === "success" && "border-success/30 bg-success-soft",
              outcome.tone === "error" && "border-destructive/30 bg-danger-soft",
              outcome.tone === "warning" && "border-warning/40 bg-warning-soft",
              outcome.tone === "info" && "border-info/30 bg-info-soft",
            )}
          >
            <div className="mt-0.5 shrink-0">
              {outcome.tone === "success" ? <DrawCheck size={18} /> : outcome.tone === "error" ? <DrawCross size={18} /> : <AlertTriangle className={cn("size-[18px]", outcome.tone === "warning" ? "text-warning" : "text-info")} />}
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-medium">{outcome.title}</p>
              {outcome.detail && <div className="break-words text-muted-foreground">{outcome.detail}</div>}
              {outcome.next && <div className="text-foreground/80">{outcome.next}</div>}
              {outcome.action && (
                <Button size="xs" variant="outline" className="mt-2" onClick={outcome.action.onClick}>
                  <RotateCcw />
                  {outcome.action.label}
                </Button>
              )}
            </div>
            {onClose && (
              <button onClick={onClose} className="-m-1 size-8 shrink-0 rounded-md p-2 text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground" aria-label="Dismiss">
                <X className="size-4" />
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export type UploadState = { phase: "idle" } | { phase: "uploading"; name: string; progress: number } | { phase: "processing"; name: string; step: string } | { phase: "done"; name: string; detail: string } | { phase: "error"; name?: string; message: string };

export function UploadZone({
  state,
  accept,
  label,
  hint,
  onFile,
  onReset,
  compact,
  current,
}: {
  state: UploadState;
  accept: string;
  label: string;
  hint: string;
  onFile: (f: File) => void;
  onReset?: () => void;
  compact?: boolean;
  current?: string | null;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const reduce = useReducedMotion();
  const open = () => input.current?.click();
  const morphing = state.phase === "uploading" || state.phase === "processing";
  const pick = (f?: File | null) => f && onFile(f);
  return (
    <div className="relative">
      <input ref={input} type="file" accept={accept} className="sr-only" tabIndex={-1} onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ""))} />
      <AnimatePresence mode="popLayout" initial={false}>
        {state.phase === "idle" || state.phase === "error" ? (
          <motion.button
            key="zone"
            type="button"
            layoutId={`upload-${label}`}
            onClick={open}
            onDragOver={(e) => (e.preventDefault(), setOver(true))}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => (e.preventDefault(), setOver(false), pick(e.dataTransfer.files?.[0]))}
            animate={{ scale: over ? 1.015 : 1 }}
            transition={spring}
            style={{ borderRadius: 12 }}
            className={cn(
              "group flex w-full flex-col items-center justify-center gap-2.5 border-[1.5px] border-dashed bg-surface px-6 text-center outline-none transition-colors duration-150 focus-visible:border-ring",
              compact ? "min-h-32 py-6" : "min-h-52 py-10",
              over ? "border-foreground/50 bg-muted" : "border-input hover:border-foreground/25 hover:bg-muted/60",
              state.phase === "error" && "animate-[shake_360ms] border-destructive/50 bg-danger-soft",
            )}
          >
            <motion.span animate={{ y: over ? -4 : 0, rotate: over && !reduce ? -6 : 0 }} transition={spring} className="flex size-12 items-center justify-center rounded-xl border bg-card text-muted-foreground shadow-xs transition-colors group-hover:text-foreground">
              {state.phase === "error" ? <X className="size-5 text-destructive" /> : <FileUp className="size-5" />}
            </motion.span>
            <span className="text-[15px] font-medium">{over ? "Drop to upload" : state.phase === "error" ? "Upload failed. Choose the file again" : current ? `Replace ${label.toLowerCase()}` : label}</span>
            <span className="max-w-sm text-[13px] leading-relaxed text-muted-foreground">{state.phase === "error" ? state.message : current ? `Current: ${current}` : hint}</span>
          </motion.button>
        ) : (
          <motion.div
            key="pill"
            layoutId={`upload-${label}`}
            transition={spring}
            style={{ borderRadius: 10 }}
            className={cn("flex w-full items-center gap-3.5 border bg-card px-4 py-3.5 shadow-xs", state.phase === "done" && "border-success/30 bg-success-soft")}
          >
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-card">
              <AnimatePresence mode="wait" initial={false}>
                {morphing ? (
                  <motion.span key="spin" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }}>
                    <Loader2 className="size-5 animate-spin text-muted-foreground" />
                  </motion.span>
                ) : (
                  <motion.span key="ok" initial={{ scale: 0.6 }} animate={{ scale: 1 }} transition={spring}>
                    <DrawCheck size={22} />
                  </motion.span>
                )}
              </AnimatePresence>
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{state.name}</p>
              <AnimatePresence mode="wait" initial={false}>
                <motion.p key={state.phase === "processing" ? state.step : state.phase} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} className="truncate text-xs text-muted-foreground">
                  {state.phase === "uploading" ? `Uploading ${Math.round(state.progress * 100)}%` : state.phase === "processing" ? state.step : state.detail}
                </motion.p>
              </AnimatePresence>
              {morphing && (
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
                  {state.phase === "uploading" ? (
                    <motion.div className="h-full rounded-full bg-foreground" animate={{ width: `${Math.max(4, state.progress * 100)}%` }} transition={{ duration: 0.2 }} />
                  ) : (
                    <motion.div className="h-full w-1/3 rounded-full bg-foreground/70" animate={{ x: ["-100%", "300%"] }} transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut" }} />
                  )}
                </div>
              )}
            </div>
            {state.phase === "done" && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }} className="flex gap-1">
                <Button size="xs" variant="ghost" onClick={open}>Replace</Button>
                {onReset && <Button size="xs" variant="ghost" onClick={onReset} aria-label="Remove file"><X /></Button>}
              </motion.div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function uploadWithProgress<T>(url: string, form: FormData, onProgress: (p: number) => void, method = "PATCH"): Promise<T> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open(method, url);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.upload.onload = () => onProgress(1);
    x.onload = () => {
      let body: { error?: string } = {};
      try {
        body = JSON.parse(x.responseText);
      } catch {}
      if (x.status >= 200 && x.status < 300) resolve(body as T);
      else reject(new Error(body.error ?? `The server answered ${x.status}.`));
    };
    x.onerror = () => reject(new Error("The connection to the local server was lost. Is it still running?"));
    x.send(form);
  });
}

export function useCycle(steps: string[], active: boolean, everyMs = 1400) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!active) return setI(0);
    const t = setInterval(() => setI((n) => Math.min(n + 1, steps.length - 1)), everyMs);
    return () => clearInterval(t);
  }, [active, steps.length, everyMs]);
  return steps[i];
}

export function NumberTicker({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("relative inline-flex overflow-hidden tabular", className)}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={value} initial={{ y: "100%", opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: "-100%", opacity: 0 }} transition={spring}>
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

export function EmptyState({ icon, title, body, action, hint }: { icon: React.ReactNode; title: string; body: React.ReactNode; action?: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: ENTER }} className="well flex flex-col items-center justify-center gap-4 px-8 py-14 text-center">
      <div className="text-muted-foreground">{icon}</div>
      <div className="space-y-1.5">
        <p className="font-serif text-[22px] leading-tight">{title}</p>
        <div className="mx-auto max-w-md text-sm leading-relaxed text-muted-foreground">{body}</div>
      </div>
      {action}
      {hint && <p className="hint max-w-sm">{hint}</p>}
    </motion.div>
  );
}

export function PageHeader({ eyebrow, title, body, actions, className }: { eyebrow?: React.ReactNode; title: React.ReactNode; body?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: ENTER }} className={cn("flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="min-w-0 space-y-2">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1 className="font-serif text-[32px] leading-[1.1] font-normal tracking-[-0.015em] sm:text-[40px]">{title}</h1>
        {body && <div className="max-w-2xl text-[15px] leading-relaxed text-muted-foreground">{body}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </motion.div>
  );
}
