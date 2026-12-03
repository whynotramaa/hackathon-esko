"use client";
import dynamic from "next/dynamic";

export type { Box } from "./artwork-canvas";
export const Artwork = dynamic(() => import("./artwork-canvas"), { ssr: false, loading: () => <div className="skeleton h-[420px] rounded-lg border" /> });
