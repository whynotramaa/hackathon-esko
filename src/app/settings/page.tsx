"use client";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, ImageIcon, KeyRound, LogIn, LogOut, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ActionButton, DrawCheck, OutcomeNotice, PageHeader, spring, useAction } from "@/components/motion";
import { connected, ModelPicker, modelOf, PROVIDERS, type AiState, type ProviderId, refreshAi, updateAi, useAi } from "@/components/ai-model";
import { SketchPlug } from "@/components/sketches";
import { cn } from "@/lib/utils";

export default function SettingsPage() {
  const { s, error } = useAi();
  useEffect(() => void refreshAi(), []);
  return (
    <div className="mx-auto max-w-5xl space-y-14 px-5 py-10 sm:px-10 sm:py-14">
      <PageHeader eyebrow="Setup" title="Settings" body="AI providers, models and the rule files the app runs on. Everything is stored on this computer." />
      <OutcomeNotice outcome={error ? { tone: "error", title: "Settings could not be loaded", detail: error, action: { label: "Try again", onClick: refreshAi } } : null} />
      {!s ? <div className="space-y-4">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-44 rounded-xl" />)}</div> : <Providers s={s} />}
      <ConfigEditor />
    </div>
  );
}

function Providers({ s }: { s: AiState }) {
  const any = PROVIDERS.some((p) => connected(s, p.id));
  const ordered = [s.provider, ...PROVIDERS.map((p) => p.id).filter((p) => p !== s.provider)];
  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h2 className="text-xl font-semibold tracking-tight">AI providers</h2>
          <p className="max-w-2xl text-[15px] leading-relaxed text-muted-foreground">A brief takes three or four calls. Each answer is cached by content, so running it again costs nothing. If the first provider fails, the next connected one is tried.</p>
        </div>
      </div>

      {!s.keyring && <OutcomeNotice outcome={{ tone: "warning", title: "No OS keyring found", detail: "Credentials are encrypted with a key kept in the system keyring. Install and unlock gnome-keyring or KWallet (Linux), then reload. Until then you cannot sign in or save a key." }} />}

      {!any && (
        <div className="well flex flex-col items-center gap-4 px-6 py-8 text-center sm:flex-row sm:text-left">
          <SketchPlug animate className="w-36 shrink-0" />
          <div className="space-y-1">
            <p className="font-medium">Connect one provider to begin</p>
            <p className="text-sm leading-relaxed text-muted-foreground">Gemini is the simplest start: paste a key from Google AI Studio, then pick a model. OpenRouter works the same way and opens up many more models.</p>
          </div>
        </div>
      )}

      <div className="panel overflow-hidden p-1.5">
        <div className="flex flex-wrap items-center gap-3 px-4 pt-3 pb-2.5">
          <p className="eyebrow">Order of use</p>
          <p className="hint">The first one runs. The others step in only if it fails.</p>
        </div>
        <ol className="grid gap-1.5 sm:grid-cols-3">
          {ordered.map((id, i) => {
            const p = PROVIDERS.find((x) => x.id === id)!;
            return (
              <motion.li layout transition={spring} key={id} className={cn("flex items-center gap-3 rounded-xl px-4 py-3.5", i === 0 ? "bg-surface ring-1 ring-border" : "")}>
                <span className={cn("flex size-7 items-center justify-center rounded-full text-xs font-semibold tabular", i === 0 ? "bg-foreground text-background" : "bg-muted text-muted-foreground")}>{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{p.name}</p>
                  <p className="hint truncate">{connected(s, id) ? modelOf(s, id) ?? "No model picked" : "Not connected"}</p>
                </div>
                {i > 0 && (
                  <Button size="icon-xs" variant="ghost" aria-label={`Use ${p.name} first`} title="Use first" onClick={() => updateAi({ provider: id })}>
                    <ArrowUp />
                  </Button>
                )}
              </motion.li>
            );
          })}
        </ol>
      </div>

      <div className="space-y-4">
        <KeyProvider s={s} id="gemini" badge="Recommended" title="Gemini" body="Your own key from Google AI Studio. Reads images, so it handles every step." keyUrl="https://aistudio.google.com/apikey" />
        <KeyProvider s={s} id="openrouter" title="OpenRouter" body="One key for models from many labs. Pick one that reads images for the artwork steps." keyUrl="https://openrouter.ai/settings/keys" />
        <ChatgptCard s={s} />
      </div>
    </section>
  );
}

function Card({ title, body, badge, status, children }: { title: string; body: string; badge?: string; status: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="panel p-6 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h3 className="text-[17px] font-semibold tracking-tight">{title}</h3>
            {badge && <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium">{badge}</span>}
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
        </div>
        {status}
      </div>
      <div className="mt-6 space-y-5">{children}</div>
    </div>
  );
}

function ModelSection({ s, id }: { s: AiState; id: ProviderId }) {
  return (
    <div className="well p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-sm font-medium">Model</p>
        {!modelOf(s, id) && <span className="hint">Pick one to use this provider</span>}
      </div>
      <ModelPicker only={id} />
    </div>
  );
}

function KeyProvider({ s, id, title, body, badge, keyUrl }: { s: AiState; id: "gemini" | "openrouter"; title: string; body: string; badge?: string; keyUrl: string }) {
  const [key, setKey] = useState("");
  const [ack, setAck] = useState(s.geminiAcknowledged);
  const has = id === "gemini" ? s.hasGeminiKey : s.hasOpenrouterKey;
  const needsAck = id === "gemini" && !ack;
  const save = useAction(async () => {
    await updateAi({ [`${id}Key`]: key, ...(id === "gemini" ? { geminiAcknowledged: true } : {}) });
    setKey("");
  });
  return (
    <Card title={title} body={body} badge={badge} status={<Status on={has} label={has ? "Key saved" : "No key"} />}>
      {id === "gemini" && (
        <div className="flex gap-3 rounded-xl border border-warning/30 bg-warning-soft p-4 text-sm">
          <ShieldAlert className="mt-0.5 size-[18px] shrink-0 text-warning" />
          <div className="space-y-2.5">
            <p className="leading-relaxed">On the free tier, Google may use what you send to improve its products. Do not send confidential artwork through a free-tier key.</p>
            <label className="flex cursor-pointer items-center gap-2.5 text-[13px]">
              <input type="checkbox" checked={ack} onChange={(e) => (setAck(e.target.checked), updateAi({ geminiAcknowledged: e.target.checked }))} className="size-4 accent-[var(--foreground)]" />
              I understand. My key is on a paid tier, or the artwork is not confidential.
            </label>
          </div>
        </div>
      )}
      <form onSubmit={(e) => (e.preventDefault(), save.run())} className="space-y-2">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <KeyRound className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={has ? "Paste a new key to replace the saved one" : "Paste the API key"} className="pl-10" disabled={needsAck || !s.keyring} aria-label={`${title} API key`} />
          </div>
          <ActionButton type="submit" phase={save.phase} disabled={!key.trim() || needsAck} busyLabel="Checking" doneLabel="Saved">Save key</ActionButton>
        </div>
        <p className="hint">
          {needsAck ? "Tick the box above to paste a key. " : "The key is checked before it is saved, and stored encrypted. "}
          Get one at <a href={keyUrl} target="_blank" rel="noreferrer" className="underline decoration-current/30 underline-offset-2 hover:decoration-current">{new URL(keyUrl).host}</a>.
        </p>
      </form>
      <OutcomeNotice outcome={save.error ? { tone: "error", title: "The key was not saved", detail: save.error } : null} onClose={save.clearError} />
      {has && (
        <>
          <ModelSection s={s} id={id} />
          <div className="flex justify-end">
            <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive" onClick={async () => (await updateAi({ [`${id}Key`]: "" }), toast.success(`${title} key removed`))}>Remove key</Button>
          </div>
        </>
      )}
    </Card>
  );
}

function ChatgptCard({ s }: { s: AiState }) {
  const isConnected = s.chatgpt?.status === "connected";
  const signIn = useAction(async () => {
    await api("/api/settings/chatgpt", { json: { action: "signin" } });
    await refreshAi();
  }, { resetMs: 2000 });
  const signOut = useAction(async () => (await api("/api/settings/chatgpt", { json: { action: "disconnect" } }), refreshAi()));
  const testImages = useAction(async () => {
    const r = await api<{ ok: boolean; detail: string }>("/api/settings/chatgpt", { json: { action: "test-images" } });
    await refreshAi();
    if (!r.ok) throw new Error("Image input does not work under plan usage. Image tasks will go to another provider.");
  });
  return (
    <Card
      title="Sign in with ChatGPT"
      body="Uses your ChatGPT plan, no API key. A second choice: sign-in can be unreliable, so keep Gemini or OpenRouter as the first provider."
      status={<Status on={isConnected && !!s.chatgpt?.sharing} label={isConnected ? (s.chatgpt?.sharing ? "Connected" : "Sharing off") : "Not connected"} />}
    >
      {isConnected && s.chatgpt?.identity?.email && <p className="text-sm">Signed in as {s.chatgpt.identity.name ?? s.chatgpt.identity.email}</p>}
      {isConnected && !s.chatgpt?.sharing && <OutcomeNotice outcome={{ tone: "warning", title: "Plan usage is not shared with this app", detail: "Sign in again and allow usage sharing, or the app cannot make calls with your plan." }} />}
      <OutcomeNotice outcome={signIn.error ? { tone: "error", title: "Sign-in did not finish", detail: signIn.error, next: "Use Gemini or OpenRouter in the meantime." } : signIn.phase === "busy" ? { tone: "info", title: "Finish signing in in your browser", detail: "A ChatGPT page opened. This page updates when you are done." } : null} />
      <div className="flex flex-wrap gap-2">
        {isConnected ? (
          <ActionButton variant="outline" phase={signOut.phase} busyLabel="Signing out" doneLabel="Signed out" onClick={() => signOut.run()}><LogOut />Sign out</ActionButton>
        ) : (
          <ActionButton variant="outline" phase={signIn.phase} disabled={!s.keyring} busyLabel="Waiting for the browser" doneLabel="Connected" onClick={() => signIn.run()}><LogIn />Sign in with ChatGPT</ActionButton>
        )}
        {signIn.phase === "busy" && <Button variant="ghost" onClick={() => api("/api/settings/chatgpt", { json: { action: "cancel" } })}>Cancel</Button>}
      </div>
      {isConnected && s.chatgpt?.sharing && (
        <>
          <ModelSection s={s} id="chatgpt" />
          <div className="well flex flex-wrap items-center gap-3 p-4">
            <ImageIcon className="size-4 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="text-sm">Image input</p>
              <p className="hint break-words">{s.chatgptImagesDetail ?? "Not tested yet. Image steps go to another provider if this fails."}</p>
            </div>
            <span className={cn("text-xs font-medium", s.chatgptImages === "ok" ? "text-success" : s.chatgptImages === "fail" ? "text-warning" : "text-muted-foreground")}>
              {s.chatgptImages === "ok" ? "Works" : s.chatgptImages === "fail" ? "Not available" : "Not tested"}
            </span>
            <ActionButton variant="outline" size="xs" phase={testImages.phase} disabled={!s.chatgptModel} busyLabel="Sending a test image" doneLabel="Images work" failLabel="Not supported" onClick={() => testImages.run()}>Test with an image</ActionButton>
          </div>
        </>
      )}
    </Card>
  );
}

function Status({ on, label }: { on: boolean; label: string }) {
  return (
    <span className={cn("flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium", on ? "bg-success-soft text-success" : "bg-muted text-muted-foreground")}>
      <AnimatePresence mode="wait" initial={false}>
        {on ? (
          <motion.span key="on" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }}><DrawCheck size={13} /></motion.span>
        ) : (
          <motion.span key="off" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="size-1.5 rounded-full bg-current" />
        )}
      </AnimatePresence>
      {label}
    </span>
  );
}

function ConfigEditor() {
  const [files, setFiles] = useState<string[]>(["app", "vocabulary", "rules", "prompts"]);
  const [name, setName] = useState("app");
  const [text, setText] = useState("");
  const [saved, setSaved] = useState("");
  const [loadErr, setLoadErr] = useState<string | null>(null);
  useEffect(() => {
    api<{ text: string }>(`/api/settings/config/${encodeURIComponent(name)}`)
      .then((r) => {
        setText(r.text);
        setSaved(r.text);
        setLoadErr(null);
        if (name === "app") {
          try {
            const ms: string[] = JSON.parse(r.text).markets ?? [];
            setFiles(["app", "vocabulary", "rules", "prompts", ...ms.map((m) => `market:${m}`)]);
          } catch {}
        }
      })
      .catch((e) => setLoadErr(e.message));
  }, [name]);
  const save = useAction(async () => {
    await api(`/api/settings/config/${encodeURIComponent(name)}`, { method: "PUT", json: { text } });
    setSaved(text);
    toast.success(`${label(name)} saved`, { description: "Validated and loaded. New briefs and re-opened briefs use it." });
  });
  const dirty = text !== saved;
  return (
    <section className="space-y-6">
      <div className="space-y-1.5">
        <h2 className="text-xl font-semibold tracking-tight">Rules and vocabulary</h2>
        <p className="max-w-2xl text-[15px] leading-relaxed text-muted-foreground">Nothing about packaging is hard-coded. Markets, change kinds, roles, implied-change rules and prompts live in these files. A file that does not validate is not saved, and the running app keeps the last good version.</p>
      </div>
      <div className="panel p-1.5">
        <div className="flex flex-wrap gap-1 p-1.5">
          {files.map((f) => (
            <button
              key={f}
              onClick={() => (!dirty || confirm("Discard unsaved edits?")) && setName(f)}
              className={cn("relative h-9 rounded-md px-3.5 text-sm transition-colors duration-150", name === f ? "text-foreground" : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground")}
            >
              {name === f && <motion.span layoutId="config-tab" transition={spring} className="absolute inset-0 rounded-md bg-surface ring-1 ring-border" />}
              <span className="relative">{label(f)}</span>
            </button>
          ))}
        </div>
        <div className="space-y-4 p-3 pt-1.5">
          <OutcomeNotice outcome={loadErr ? { tone: "error", title: "Could not open the file", detail: loadErr } : save.error ? { tone: "error", title: `${label(name)} was not saved`, detail: <pre className="max-h-48 overflow-auto font-mono text-xs whitespace-pre-wrap">{save.error}</pre>, next: "Fix the fields listed above. The app is still running on the previous version." } : null} onClose={save.clearError} />
          <Textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} className={cn("min-h-[460px] bg-surface font-mono text-[12.5px] leading-relaxed shadow-none", save.phase === "fail" && "animate-[shake_360ms]")} />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <p className="hint mr-auto">{dirty ? "Unsaved edits. Saving checks the file against its schema first." : "Edit the JSON, then validate and save."}</p>
            {dirty && <Button variant="ghost" onClick={() => setText(saved)}>Discard</Button>}
            <ActionButton phase={save.phase} disabled={!dirty} busyLabel="Validating" doneLabel="Saved" failLabel="Invalid" onClick={() => save.run()}>Validate and save</ActionButton>
          </div>
        </div>
      </div>
    </section>
  );
}

const label = (f: string) => (f.startsWith("market:") ? `Market: ${f.slice(7)}` : f[0].toUpperCase() + f.slice(1));
