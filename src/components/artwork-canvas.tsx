"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Group, Image as KImage, Layer, Rect as KRect, Stage, Text as KText } from "react-konva";
import type Konva from "konva";
import { animate } from "motion";
import { Maximize, Minus, Plus } from "lucide-react";
import { useTheme } from "next-themes";
import type { Panel, Rect } from "@/lib/types";
import { Button } from "@/components/ui/button";

export type Box = { id: string; rect: Rect; tone: "active" | "change" | "muted" | "pick" | "keep" | "blocked" | "done"; label?: string; onClick?: () => void };

export type CanvasProps = {
  src: string;
  width: number;
  height: number;
  panels?: Panel[];
  showPanels?: boolean;
  boxes?: Box[];
  focus?: Rect | null;
  draw?: boolean;
  onDraw?: (r: Rect) => void;
  onHover?: (id: string | null) => void;
  heightPx?: number;
  className?: string;
};

const TONES = {
  light: { active: "#2563eb", change: "#dc2626", muted: "#94a3b8", pick: "#0891b2", keep: "#64748b", blocked: "#d97706", done: "#16a34a", panel: "#94a3b8", label: "#0f172a" },
  dark: { active: "#60a5fa", change: "#f87171", muted: "#64748b", pick: "#22d3ee", keep: "#94a3b8", blocked: "#fbbf24", done: "#4ade80", panel: "#64748b", label: "#f8fafc" },
};

export default function ArtworkCanvas({ src, width, height, panels = [], showPanels, boxes = [], focus, draw, onDraw, onHover, heightPx = 560, className }: CanvasProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const [cw, setCw] = useState(0);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const [hover, setHover] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const { resolvedTheme } = useTheme();
  const T = TONES[resolvedTheme === "dark" ? "dark" : "light"];

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setCw(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setFailed(false);
    const i = new window.Image();
    i.onload = () => setImg(i);
    i.onerror = () => setFailed(true);
    i.src = src;
  }, [src]);

  const fit = cw ? Math.min(cw / width, heightPx / height) : 1;
  const ch = Math.min(heightPx, Math.ceil(height * fit));
  const home = useMemo(() => ({ s: fit, x: (cw - width * fit) / 2, y: (ch - height * fit) / 2 }), [fit, cw, ch, width, height]);

  const tween = (to: { s: number; x: number; y: number }) => {
    const from = viewRef.current;
    animate(0, 1, { duration: 0.5, ease: [0.65, 0, 0.35, 1], onUpdate: (t) => setView({ s: from.s + (to.s - from.s) * t, x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }) });
  };

  useEffect(() => {
    if (!cw) return;
    if (!focus) return tween(home);
    const fw = focus[2] - focus[0], fh = focus[3] - focus[1];
    const s = Math.max(fit, Math.min(fit * 6, Math.min((cw * 0.45) / Math.max(fw, 1), (ch * 0.45) / Math.max(fh, 1))));
    const cx = (focus[0] + focus[2]) / 2, cy = (focus[1] + focus[3]) / 2;
    tween({ s, x: cw / 2 - cx * s, y: ch / 2 - cy * s });
  }, [focus?.join(","), cw, ch]);

  const zoomAt = (factor: number, px = cw / 2, py = ch / 2) => {
    const v = viewRef.current;
    const s = Math.max(fit * 0.8, Math.min(fit * 12, v.s * factor));
    setView({ s, x: px - ((px - v.x) / v.s) * s, y: py - ((py - v.y) / v.s) * s });
  };

  const toPage = (stage: Konva.Stage) => {
    const p = stage.getPointerPosition();
    if (!p) return null;
    const v = viewRef.current;
    return { x: (p.x - v.x) / v.s, y: (p.y - v.y) / v.s };
  };

  const sw = 1.5 / view.s;
  const fontSize = 11 / view.s;
  const ordered = [...boxes].sort((a, b) => (a.tone === "active" ? 1 : 0) - (b.tone === "active" ? 1 : 0));

  return (
    <div className={className}>
      <div ref={wrap} className="relative overflow-hidden rounded-xl border bg-surface" style={{ height: ch || heightPx, cursor: draw ? "crosshair" : view.s > fit * 1.01 ? "grab" : "default" }}>
        {!img && !failed && <div className="skeleton absolute inset-0" />}
        {failed && <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">The artwork preview could not be loaded. Re-upload the file on the Inputs step.</div>}
        {cw > 0 && img && (
          <Stage
            width={cw}
            height={ch}
            scaleX={view.s}
            scaleY={view.s}
            x={view.x}
            y={view.y}
            draggable={!draw}
            onDragEnd={(e) => e.target === e.target.getStage() && setView((v) => ({ ...v, x: e.target.x(), y: e.target.y() }))}
            onWheel={(e) => {
              e.evt.preventDefault();
              const p = e.target.getStage()!.getPointerPosition()!;
              zoomAt(e.evt.deltaY < 0 ? 1.12 : 1 / 1.12, p.x, p.y);
            }}
            onMouseDown={(e) => {
              if (!draw) return;
              const p = toPage(e.target.getStage()!);
              if (p) setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
            }}
            onMouseMove={(e) => {
              if (!draw || !drag) return;
              const p = toPage(e.target.getStage()!);
              if (p) setDrag({ ...drag, x1: p.x, y1: p.y });
            }}
            onMouseUp={() => {
              if (!drag) return;
              const r: Rect = [Math.min(drag.x0, drag.x1), Math.min(drag.y0, drag.y1), Math.max(drag.x0, drag.x1), Math.max(drag.y0, drag.y1)];
              setDrag(null);
              if (r[2] - r[0] > 4 && r[3] - r[1] > 4) onDraw?.(r);
            }}
          >
            <Layer listening={false}>
              <KImage image={img} width={width} height={height} />
            </Layer>
            {showPanels && (
              <Layer listening={false}>
                {panels.map((p) => (
                  <Group key={p.id}>
                    <KRect x={p.bbox[0]} y={p.bbox[1]} width={p.bbox[2] - p.bbox[0]} height={p.bbox[3] - p.bbox[1]} stroke={T.active} strokeWidth={sw} dash={[6 / view.s, 4 / view.s]} opacity={0.9} />
                    <KRect x={p.bbox[0] + 4 / view.s} y={p.bbox[1] + 4 / view.s} width={Math.max(40, p.name.length * 7 + 12) / view.s} height={18 / view.s} fill={T.active} cornerRadius={4 / view.s} />
                    <KText x={p.bbox[0] + 10 / view.s} y={p.bbox[1] + 7.5 / view.s} text={p.name} fontSize={fontSize} fill="#fff" fontStyle="bold" />
                  </Group>
                ))}
              </Layer>
            )}
            <Layer>
              {ordered.map((b) => {
                const c = T[b.tone];
                const on = hover === b.id || b.tone === "active";
                const pad = 2 / view.s;
                return (
                  <Group
                    key={b.id}
                    onMouseEnter={(e) => {
                      setHover(b.id);
                      onHover?.(b.id);
                      if (b.onClick) e.target.getStage()!.container().style.cursor = "pointer";
                    }}
                    onMouseLeave={(e) => {
                      setHover(null);
                      onHover?.(null);
                      e.target.getStage()!.container().style.cursor = "";
                    }}
                    onClick={b.onClick}
                    onTap={b.onClick}
                  >
                    <KRect
                      x={b.rect[0] - pad}
                      y={b.rect[1] - pad}
                      width={b.rect[2] - b.rect[0] + pad * 2}
                      height={b.rect[3] - b.rect[1] + pad * 2}
                      stroke={c}
                      strokeWidth={on ? sw * 1.6 : sw}
                      fill={on ? hexA(c, 0.16) : hexA(c, 0.06)}
                      opacity={b.tone === "muted" || b.tone === "keep" ? (on ? 0.9 : 0.45) : 1}
                      cornerRadius={2 / view.s}
                      dash={b.tone === "blocked" || b.tone === "pick" ? [4 / view.s, 3 / view.s] : undefined}
                    />
                    {b.label && (
                      <Group x={b.rect[0] - pad} y={b.rect[1] - pad - 16 / view.s}>
                        <KRect width={(b.label.length * 6.5 + 10) / view.s} height={15 / view.s} fill={c} cornerRadius={3 / view.s} />
                        <KText x={5 / view.s} y={2.5 / view.s} text={b.label} fontSize={10.5 / view.s} fill="#fff" fontStyle="bold" />
                      </Group>
                    )}
                  </Group>
                );
              })}
              {drag && <KRect x={Math.min(drag.x0, drag.x1)} y={Math.min(drag.y0, drag.y1)} width={Math.abs(drag.x1 - drag.x0)} height={Math.abs(drag.y1 - drag.y0)} stroke={T.pick} strokeWidth={sw} dash={[5 / view.s, 3 / view.s]} fill={hexA(T.pick, 0.1)} />}
            </Layer>
          </Stage>
        )}
        <div className="absolute right-3 bottom-3 flex items-center gap-0.5 rounded-lg border bg-card/95 p-1 shadow-md backdrop-blur">
          <Button variant="ghost" size="icon-xs" onClick={() => zoomAt(1 / 1.3)} aria-label="Zoom out"><Minus /></Button>
          <span className="w-10 text-center text-[11px] text-muted-foreground tabular">{Math.round((view.s / (fit || 1)) * 100)}%</span>
          <Button variant="ghost" size="icon-xs" onClick={() => zoomAt(1.3)} aria-label="Zoom in"><Plus /></Button>
          <Button variant="ghost" size="icon-xs" onClick={() => tween(home)} aria-label="Fit artwork"><Maximize /></Button>
        </div>
      </div>
    </div>
  );
}

function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
