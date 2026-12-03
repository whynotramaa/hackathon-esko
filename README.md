# Revision Brief

Revision Brief turns a product team's artwork change email into a revision brief for the design agency. You give it the email, the current pack artwork, and optionally the content sheet. It produces a table of every change. Each row names an element, its current value, the new value, where it sits on the artwork, the reason, and the email line or answer it came from. A separate list covers everything that must stay as it is.

It runs locally. Packaging knowledge lives in JSON config files, not in code.

## Setup

You need Node 22.5 or later (for `node:sqlite`) and pnpm.

```sh
pnpm install
pnpm exec playwright install chromium
pnpm build && pnpm start
```

Then open http://localhost:3000. For development, run `pnpm dev`.

The Chromium download is only needed for the PDF brief. If you already have Chrome or Chromium, set `CHROME_PATH` and skip that step. On first OCR use, the app downloads the PaddleOCR models to `~/.cache/ppu-paddle-ocr`. OCR only runs for outlined PDFs and images.

Credentials are encrypted with a key held in the OS keyring: libsecret (`secret-tool`) on Linux, Keychain on macOS, DPAPI on Windows. On Linux without gnome-keyring or KWallet, you cannot sign in or save a key.

## AI providers

Open Settings and connect at least one provider. They run in the order shown on that page. The first one handles every call, and the others step in only if it fails.

- **Gemini** is first by default. It uses your own API key from Google AI Studio. On the free tier, Google may use what you send to improve its products, so the page makes you confirm this before it saves a key.
- **OpenRouter** uses one API key for models from many labs. Pick a model that reads images, or the artwork steps go to another provider.
- **Sign in with ChatGPT** uses your ChatGPT plan through `@siwc/local`. It is the fallback choice. The OAuth callback listens on port 47615 (set `CHATGPT_REDIRECT_PORT` to change it). Use **Test with an image** to find out whether the plan endpoint accepts images.

The app never picks a model for you. Each provider lists its models at runtime, and a provider with no chosen model is skipped. You can switch the model from the sidebar or from the switcher at the top of each brief. When an AI step fails, its error has a **Change model** button.

A brief takes three or four calls: read the email, label text blocks the keyword rules missed, describe the graphics, and an optional review pass. Each response is cached in SQLite by a hash of the prompt, the images and the schema, so a rerun costs nothing. An invalid answer gets one retry with the validation error. If the second try fails, the next provider is tried.

## How it works

The LLM reads, classifies and phrases. Code does geometry, matching, rules and validation.

1. **Ingest** (`src/lib/artwork/ingest.ts`). MuPDF walks the page with a custom device. It collects glyphs, paths and images, and it skips non-printing layers such as dimensions and guides. Cut and crease lines are rasterised at 1 mm, and a flood fill finds the panels. Panels are named from guide-layer labels where they exist. Otherwise the names come from a few rules: the biggest type is the front, the most text is the back, and so on. Barcodes are found as runs of thin bars of equal height. Text with fewer than 40 vector characters goes to PaddleOCR.
2. **Changes** (`src/lib/pipeline/ai.ts`). The model returns structured changes. Code checks that each quote is a verbatim substring of the email, and that each "from" and "to" value appears in it. A change with a quote that does not match cannot be confirmed.
3. **Rules** (`config/rules.json`, `src/lib/pipeline/engine.ts`). Implied changes come from declarative rules. Examples: a new net quantity is replaced everywhere it appears, servings are recomputed, a price question is asked, the unit price is derived, numeral height is checked against the market. A removed ingredient finds every mention and asks about a QUID and the vegan claim. Missing or conflicting information becomes a question. A skipped question leaves its rows blocked.
4. **Brief** (`src/lib/project.ts`). Each row gets its decision (pending, accepted, edited or rejected) and a full history. If the proposed value changes after you decided, the row goes back to pending. You cannot finalise while any row is pending or blocked.
5. **Export** (`src/lib/export/`). Each version freezes a snapshot and records the difference from the previous one. The exports are a PDF brief (a print route rendered by Playwright), an XLSX workbook (brief, Do not change, rejected rows, questions, changes since the last version), and the artwork annotated with numbered boxes as real PDF annotations.

## Configuration

Everything domain-specific lives in `config/`. The files are validated with Zod at startup and on every save from Settings. An invalid file is rejected and the app keeps the last good version.

| File | Holds |
|---|---|
| `app.json` | Default market, render DPI, OCR thresholds, panel detection, barcode and graphic limits, matching thresholds, LLM temperature and retries |
| `markets/*.json` | Units and conversions, currency, unit sale price bands, net quantity size and placement, claim authorities. India is the default; US is included |
| `vocabulary.json` | Change kinds, element roles and their patterns, animal-derived ingredients, dietary claims, serving patterns, spec sheet field names |
| `rules.json` | The implied-change rules, their questions and their wording |
| `prompts.json` | The four prompt templates |

To add a market, copy `config/markets/us.json`, edit it, and list it in `app.json`.

## Testing

```sh
pnpm typecheck
pnpm e2e          # synthetic pack, India market
pnpm e2e:real     # the real carton with its content sheet, US market
```

The end-to-end script runs the whole service layer against a temporary database. It covers ingest, change extraction, the rules, answers, decisions, two exported versions with a barcode filled in between them, and the XLSX and annotated PDF. LLM responses are replayed from `fixtures/berry-crunch/llm/` through `BRIEF_LLM_REPLAY_DIR`, so the script needs no account and spends no tokens. Output files land in `.e2e/out/`.

`pnpm fixtures` regenerates the synthetic Dancing Fish pack in `fixtures/berry-crunch/`. It writes a vector PDF with a dieline layer and spot colour, an outlined version (this needs Ghostscript), a 150 dpi PNG, and the change email.

## Without an AI provider

The app still produces a full brief with nothing connected, except for reading the email, which needs a model:

- Element roles come from the keyword patterns in `vocabulary.json`.
- Graphics are labelled on your computer by a CLIP model (`Xenova/clip-vit-base-patch32`, set in `app.json` under `graphics.local`). The candidates are the terms being removed or replaced, plus a short list of everyday subjects. The model downloads to `data/models` on first use. It is also used when ChatGPT cannot take images and no Gemini key is set.

Live calls to ChatGPT and Gemini were not run while this repo was built, because no account was connected. The replayed fixtures exercise everything after the call. Sign in from Settings, then press **Test with an image** to check the image path on your plan.

## Licences

The app is open source. `vendor/siwc-local` is the Sign in with ChatGPT DevKit SDK, vendored because it is not published on npm. It is under the **Sign-in with ChatGPT DevKit Noncommercial License** (see `vendor/siwc-local/LICENSE`). The changes, which add image input and JSON schema output, are listed in `vendor/siwc-local/CHANGES.md`. That licence allows plan usage only for local, noncommercial use.
