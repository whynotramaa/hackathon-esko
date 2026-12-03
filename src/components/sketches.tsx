import { cn } from "@/lib/utils";

type P = { className?: string; animate?: boolean };
const line = (animate?: boolean, delay = 0) => ({ pathLength: 1, className: animate ? "draw" : undefined, style: animate ? { animationDelay: `${delay}ms` } : undefined });

export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn("size-8", className)} aria-hidden>
      <path d="M5.6 16.4C6 9.5 9.6 5.9 16.6 5.5c10.3-.6 20.6-.6 30.9 0 7 .4 10.6 4 11 11 .6 10.4.6 20.8 0 31.2-.4 6.9-4 10.5-11 10.9-10.3.6-20.6.6-30.9 0-7-.4-10.6-4-11-10.9-.6-10.4-.6-20.8 0-31.3z" fill="#D97757" />
      <g stroke="#191817" strokeWidth={2.6} strokeLinejoin="round" strokeLinecap="round">
        <path d="M32.2 28.6c-6.2-2.6-12.1-5.2-17.6-8.2.1 7.9.2 15.8-.2 23.6 5.8 2.9 11.6 5.6 17.6 8.1.4-7.8.4-15.6.2-23.5z" fill="#F0EEE6" />
        <path d="M32.2 28.6c6.1-2.5 12-5.3 17.6-8.4.3 7.9.3 15.9-.1 23.8-5.7 3-11.6 5.6-17.7 8.1.4-7.8.4-15.6.2-23.5z" fill="#E2D9CB" />
        <path d="M14.6 20.4c5.9-2.8 11.8-5.6 17.7-8 5.9 2.5 11.7 5.1 17.5 7.8-5.8 3.1-11.6 5.9-17.6 8.4-6-2.5-11.9-5.2-17.6-8.2z" fill="#FAF9F5" />
        <path d="M49.8 20.2c2.6-1.9 4.9-3.9 6.8-6-5.9-2.7-11.8-5.2-17.8-7.4-2.2 1.9-4.4 3.8-6.5 5.6" fill="none" />
        <path d="M19.4 36.6c1.6 1.6 3.1 3.3 4.4 5.2 1.6-4 3.6-7.6 6-10.8" fill="none" stroke="#C2593A" strokeWidth={2.8} />
      </g>
    </svg>
  );
}

export function SketchCarton({ className, animate }: P) {
  return (
    <svg viewBox="0 0 200 150" className={cn("w-48", className)} aria-hidden>
      <path d="M58 40c18-10 52-14 82-6 20 6 30 24 26 50-4 30-26 46-60 48-34 2-62-10-68-36-6-24 2-46 20-56z" className="fill-clay-soft" />
      <g className="sketch text-foreground/80">
        <path {...line(animate)} d="M52 58l46-18 48 14-1 56-47 20-46-18z" />
        <path {...line(animate, 120)} d="M52 58l47 16 47-20M99 74l-1 56" />
        <path {...line(animate, 240)} d="M66 84c8 3 16 6 23 8M66 96c6 2 12 4 17 6" />
        <path {...line(animate, 360)} d="M110 92l7 6 14-18" className={cn("text-clay", animate && "draw")} stroke="currentColor" strokeWidth={2} />
        <path {...line(animate, 480)} d="M150 26l18 18-34 34-22 6 5-22z M144 32l18 18" />
      </g>
    </svg>
  );
}

export function SketchDieline({ className, animate }: P) {
  return (
    <svg viewBox="0 0 220 150" className={cn("w-52", className)} aria-hidden>
      <path d="M40 50c30-24 110-30 146-6 18 12 18 52-4 70-28 22-104 22-136 6-22-12-24-50-6-70z" className="fill-clay-soft" />
      <g className="sketch text-foreground/75">
        <path {...line(animate)} d="M30 52h40v50H30zM70 52h46v50H70zM116 52h40v50h-40zM156 52h34v50h-34z" />
        <path {...line(animate, 160)} d="M70 52l6-22h34l6 22M70 102l6 20h34l6-20" strokeDasharray={animate ? undefined : "4 5"} />
        <path {...line(animate, 320)} d="M82 70h22M82 78h14M126 70h20" />
      </g>
    </svg>
  );
}

export function SketchPlug({ className, animate }: P) {
  return (
    <svg viewBox="0 0 200 120" className={cn("w-40", className)} aria-hidden>
      <path d="M50 30c26-14 80-16 106 2 16 12 14 44-6 56-26 16-82 16-102 0-16-14-16-46 2-58z" className="fill-clay-soft" />
      <g className="sketch text-foreground/80">
        <path {...line(animate)} d="M28 64c14 0 24-2 34-2M62 50h18c8 0 14 6 14 14s-6 14-14 14H62zM62 56h-8M62 72h-8" />
        <path {...line(animate, 200)} d="M172 64c-14 0-22 2-32 2M140 50h-16c-8 0-14 6-14 14s6 14 14 14h16z" />
        <path {...line(animate, 400)} d="M100 36l2-8M112 40l6-6M88 40l-6-6" className={cn("text-clay", animate && "draw")} stroke="currentColor" />
      </g>
    </svg>
  );
}
