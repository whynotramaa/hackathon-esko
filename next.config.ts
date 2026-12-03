import type { NextConfig } from "next";

const onVercel = !!process.env.VERCEL;
const heavy = ["onnxruntime-node", "onnxruntime-web", "onnxruntime-common", "@huggingface+transformers", "@huggingface/transformers", "ppu-paddle-ocr", "playwright-core", "sharp", "@img"];

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_DEMO: onVercel ? "1" : "" },
  outputFileTracingIncludes: { "/**": ["./config/**/*.json"] },
  ...(onVercel && { outputFileTracingExcludes: { "/**": heavy.flatMap((h) => [`./node_modules/${h}/**/*`, `./node_modules/.pnpm/${h}*/**/*`]) } }),
  serverExternalPackages: ["mupdf", "@huggingface/transformers", "ppu-paddle-ocr", "onnxruntime-node", "exceljs", "playwright-core", "@siwc/local", "@google/genai"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
