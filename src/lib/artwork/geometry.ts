import type { Rect } from "../types";

export const area = (r: Rect) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
export const center = (r: Rect): [number, number] => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
export const union = (a: Rect, b: Rect): Rect => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
export const unionAll = (rs: Rect[]): Rect => rs.reduce(union);
export const contains = (outer: Rect, p: [number, number]) => p[0] >= outer[0] && p[0] <= outer[2] && p[1] >= outer[1] && p[1] <= outer[3];
export const intersect = (a: Rect, b: Rect): Rect => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
export const overlapArea = (a: Rect, b: Rect) => area(intersect(a, b));
export const gap = (a: Rect, b: Rect) => {
  const dx = Math.max(0, Math.max(a[0], b[0]) - Math.min(a[2], b[2]));
  const dy = Math.max(0, Math.max(a[1], b[1]) - Math.min(a[3], b[3]));
  return Math.hypot(dx, dy);
};
export const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
export const roundRect = (r: Rect): Rect => [round(r[0]), round(r[1]), round(r[2]), round(r[3])];
