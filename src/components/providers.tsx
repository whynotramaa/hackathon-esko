"use client";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MotionRoot } from "@/components/motion";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <MotionRoot>
        <TooltipProvider>
          {children}
          <Toaster closeButton position="bottom-right" toastOptions={{ classNames: { toast: "!rounded-2xl !border !border-border !shadow-lg !px-4 !py-3.5 !font-sans" } }} />
        </TooltipProvider>
      </MotionRoot>
    </ThemeProvider>
  );
}
