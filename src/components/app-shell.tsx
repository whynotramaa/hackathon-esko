"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { FileText, Info, Moon, Plus, Settings2, Sun } from "lucide-react";
import { Mark } from "@/components/sketches";
import { ModelButton } from "@/components/ai-model";
import { buttonVariants } from "@/components/ui/button";
import { api } from "@/lib/client";
import { cn } from "@/lib/utils";

type Recent = { id: string; name: string };

function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const toggle = () => setTheme(resolvedTheme === "dark" ? "light" : "dark");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "D" && e.shiftKey && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return (
    <button onClick={toggle} aria-label="Switch light or dark mode (Shift+D)" title="Light or dark (Shift+D)" className={cn("flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-[color,background-color,transform] duration-150 hover:bg-foreground/[0.05] hover:text-foreground active:scale-[0.94]", className)}>
      <Sun className="hidden size-[18px] dark:block" />
      <Moon className="size-[18px] dark:hidden" />
    </button>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [recent, setRecent] = useState<Recent[]>([]);
  useEffect(() => {
    if (path.startsWith("/print")) return;
    api<{ projects: Recent[] }>("/api/projects").then((d) => setRecent(d.projects.slice(0, 5))).catch(() => {});
  }, [path]);
  if (path.startsWith("/print")) return <>{children}</>;

  const briefsActive = path === "/";
  const item = (href: string, label: string, icon: React.ReactNode, active: boolean) => (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-10 items-center gap-3 rounded-lg px-3 text-[14.5px] transition-[background-color,color,box-shadow] duration-150",
        active ? "bg-card text-foreground shadow-xs ring-1 ring-border" : "text-foreground/70 hover:bg-foreground/[0.04] hover:text-foreground",
      )}
    >
      <span className={cn("flex size-5 items-center justify-center", active ? "text-foreground" : "text-muted-foreground")}>{icon}</span>
      {label}
    </Link>
  );

  return (
    <div className="min-h-dvh lg:flex">
      <aside className="sticky top-0 hidden h-dvh w-[272px] shrink-0 flex-col px-4 pt-6 pb-4 lg:flex print:hidden">
        <div className="flex items-center gap-2.5 px-2">
          <Link href="/" className="flex items-center gap-2.5">
            <Mark className="size-8" />
            <span className="text-[17px] font-semibold tracking-tight">Revision Brief</span>
          </Link>
          <ThemeToggle className="ml-auto" />
        </div>

        <Link href="/?new=1" onClick={(e) => path === "/" && (e.preventDefault(), window.dispatchEvent(new Event("new-brief")))} className={cn(buttonVariants({ size: "default" }), "mt-7 w-full justify-start")}>
          <Plus />
          New brief
          <kbd className="ml-auto rounded-md bg-primary-foreground/12 px-1.5 font-mono text-[11px] text-primary-foreground/70">N</kbd>
        </Link>

        <nav className="mt-7 space-y-1" aria-label="Main">
          <p className="eyebrow px-3 pb-1.5">Workspace</p>
          {item("/", "Briefs", <FileText className="size-[18px]" />, briefsActive)}
          {item("/settings", "Settings", <Settings2 className="size-[18px]" />, path.startsWith("/settings"))}
          {process.env.NEXT_PUBLIC_DEMO === "1" && item("/deployment", "About this preview", <Info className="size-[18px]" />, path.startsWith("/deployment"))}
        </nav>

        {recent.length > 0 && (
          <div className="mt-7 min-h-0 space-y-0.5 overflow-y-auto">
            <p className="eyebrow px-3 pb-1.5">Recent</p>
            {recent.map((r) => {
              const active = path === `/projects/${r.id}`;
              return (
                <Link
                  key={r.id}
                  href={`/projects/${r.id}`}
                  className={cn("flex h-9 items-center gap-2.5 rounded-md px-3 text-sm transition-colors duration-150", active ? "bg-card text-foreground shadow-xs ring-1 ring-border" : "text-foreground/65 hover:bg-foreground/[0.04] hover:text-foreground")}
                >
                  <span className={cn("size-1.5 shrink-0 rounded-full", active ? "bg-foreground" : "bg-foreground/20")} />
                  <span className="truncate">{r.name}</span>
                </Link>
              );
            })}
          </div>
        )}

        <div className="mt-auto rounded-xl border bg-card p-3.5 shadow-xs">
          <p className="eyebrow mb-2">AI model</p>
          <ModelButton side="right" align="end" className="w-full" />
          <p className="hint mt-2.5">Switch it here any time. Each brief also has its own switcher.</p>
        </div>
      </aside>

      <div className="min-w-0 flex-1 lg:py-3 lg:pr-3">
        {process.env.NEXT_PUBLIC_DEMO === "1" && !path.startsWith("/deployment") && (
          <Link href="/deployment" className="mb-3 flex items-center gap-3 border-b bg-card px-4 py-3 text-sm transition-colors hover:bg-surface lg:rounded-xl lg:border">
            <span className="size-2 shrink-0 rounded-full bg-warning" />
            <span className="min-w-0 flex-1"><span className="font-medium">Preview only.</span> <span className="text-muted-foreground">The backend needs a local machine, so uploads and AI calls may fail here.</span></span>
            <span className="shrink-0 font-medium underline decoration-foreground/30 underline-offset-4">Why, and how to run it</span>
          </Link>
        )}
        <header className="sticky top-0 z-40 flex h-14 items-center gap-1 border-b bg-canvas/90 px-4 backdrop-blur lg:hidden print:hidden">
          <Link href="/" className="mr-3 flex items-center gap-2">
            <Mark className="size-7" />
            <span className="font-semibold tracking-tight">Revision Brief</span>
          </Link>
          <Link href="/" className={cn("rounded-md px-3 py-2 text-sm", briefsActive ? "bg-card shadow-xs ring-1 ring-border" : "text-muted-foreground")}>Briefs</Link>
          <Link href="/settings" className={cn("rounded-md px-3 py-2 text-sm", path.startsWith("/settings") ? "bg-card shadow-xs ring-1 ring-border" : "text-muted-foreground")}>Settings</Link>
          <ThemeToggle className="ml-auto" />
        </header>
        <main className="min-h-[calc(100dvh-3.5rem)] bg-background lg:min-h-[calc(100dvh-1.5rem)] lg:rounded-2xl lg:border lg:shadow-xs">{children}</main>
      </div>
    </div>
  );
}
