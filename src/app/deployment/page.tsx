import Link from "next/link";
import { ArrowUpRight, Database, FileDown, KeyRound, ScanText } from "lucide-react";
import { PageHeader } from "@/components/motion";
import { SketchCarton } from "@/components/sketches";
import { buttonVariants } from "@/components/ui/button";

const REPO = "https://github.com/whynotramaa/hackathon-esko";

const REASONS = [
  { icon: Database, title: "Storage resets", body: "Briefs, uploads and settings live in a SQLite file and a local folder. On Vercel each server instance starts with an empty folder that is wiped after a few minutes, so a brief you create here can disappear between clicks." },
  { icon: KeyRound, title: "No keyring for API keys", body: "The app encrypts your Gemini and OpenRouter keys with a key held in the operating system keyring. Vercel has no keyring, so the Settings page cannot save a key here." },
  { icon: ScanText, title: "OCR and image models are too big", body: "Outlined PDFs and images are read with PaddleOCR, and graphics are labelled with a local CLIP model. Their runtime alone is over 500 MB, and a Vercel function is capped at 250 MB, so this preview leaves them out." },
  { icon: FileDown, title: "The PDF brief needs Chromium", body: "The PDF export renders the brief in headless Chromium through Playwright. Vercel functions do not ship a browser, so the PDF download fails here. The XLSX and annotated artwork exports do not need it." },
];

export default function DeploymentPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-12 px-5 py-10 sm:px-10 sm:py-14">
      <PageHeader
        eyebrow="About this preview"
        title="The interface runs here. The backend runs on your machine."
        body="We built Revision Brief during a hackathon and ran out of time to move its storage, keys and models to hosted services. This Vercel deployment shows the interface. To run the whole thing, clone it from GitHub and start it locally."
        actions={
          <a href={REPO} target="_blank" rel="noreferrer" className={buttonVariants({ size: "lg" })}>
            Get it on GitHub
            <ArrowUpRight />
          </a>
        }
      />

      <div className="well flex flex-col items-center gap-6 p-6 sm:flex-row sm:p-8">
        <SketchCarton animate className="w-44 shrink-0" />
        <div className="space-y-2">
          <p className="font-medium">What the app does</p>
          <p className="text-sm leading-relaxed text-muted-foreground">You give it the product team&apos;s change email and the current pack artwork. It finds every change the email asks for, works out the changes it implies, asks about anything missing, and exports a brief the design agency can work from. Every row quotes the email and points at a spot on the artwork.</p>
        </div>
      </div>

      <section className="space-y-5">
        <h2 className="text-xl tracking-tight">Why the backend does not run on Vercel</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {REASONS.map((r) => (
            <div key={r.title} className="panel space-y-3 p-6">
              <span className="flex size-10 items-center justify-center rounded-lg bg-muted"><r.icon className="size-[18px]" /></span>
              <p className="font-medium">{r.title}</p>
              <p className="text-sm leading-relaxed text-muted-foreground">{r.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-5">
        <h2 className="text-xl tracking-tight">Run the full app</h2>
        <div className="panel space-y-4 p-6">
          <p className="text-sm text-muted-foreground">You need Node 22.5 or later and pnpm. On Linux you also need gnome-keyring or KWallet for saving API keys.</p>
          <pre className="overflow-x-auto rounded-lg bg-muted p-4 font-mono text-[13px] leading-relaxed">{`git clone ${REPO}.git
cd hackathon-esko
pnpm install
pnpm exec playwright install chromium
pnpm build && pnpm start`}</pre>
          <p className="hint">Then open http://localhost:3000, add a Gemini or OpenRouter key in Settings, and pick a model.</p>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <a href={REPO} target="_blank" rel="noreferrer" className={buttonVariants({ size: "lg" })}>
          Get it on GitHub
          <ArrowUpRight />
        </a>
        <Link href="/" className={buttonVariants({ size: "lg", variant: "outline" })}>Look around the interface</Link>
      </div>
    </div>
  );
}
