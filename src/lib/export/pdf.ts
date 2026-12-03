import { existsSync } from "node:fs";

const CANDIDATES = [
  process.env.CHROME_PATH,
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
];

export async function renderPdf(url: string) {
  const { chromium } = await import("playwright-core");
  let executablePath: string | undefined;
  try {
    const p = chromium.executablePath();
    if (p && existsSync(p)) executablePath = p;
  } catch {}
  executablePath ??= CANDIDATES.find((c): c is string => !!c && existsSync(c));
  if (!executablePath) throw new Error("No Chromium found for PDF export. Run `pnpm exec playwright install chromium` or set CHROME_PATH.");
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: "networkidle" });
    await page.emulateMedia({ media: "print" });
    return new Uint8Array(await page.pdf({ format: "A4", landscape: true, printBackground: true, margin: { top: "12mm", bottom: "12mm", left: "10mm", right: "10mm" } }));
  } finally {
    await browser.close();
  }
}
