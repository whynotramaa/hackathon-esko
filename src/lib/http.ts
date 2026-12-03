import { NextResponse } from "next/server";
import { NotFound } from "./project";
import { LlmUnavailable } from "./llm";

export function handle<A extends unknown[]>(fn: (...a: A) => Promise<unknown>) {
  return async (...a: A) => {
    try {
      const out = await fn(...a);
      return out instanceof Response ? out : NextResponse.json(out ?? { ok: true });
    } catch (e) {
      const err = e as Error;
      const status = e instanceof NotFound ? 404 : e instanceof LlmUnavailable ? 503 : 400;
      if (status === 400 && !(err.message ?? "").length) console.error(e);
      return NextResponse.json({ error: err.message ?? String(e), attempts: e instanceof LlmUnavailable ? e.attempts : undefined }, { status });
    }
  };
}

export const file = (bytes: Uint8Array, type: string, name?: string, inline = false) =>
  new Response(Buffer.from(bytes), {
    headers: {
      "content-type": type,
      "cache-control": "no-store",
      ...(name ? { "content-disposition": `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\w.\- ]/g, "_")}"` } : {}),
    },
  });
