"use client";

import { MoonStar, SunMedium } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";

type Theme = "light" | "dark";

// The theme is the class of <html>: the inline script in app/layout.tsx applied the saved one before the
// first paint. The server cannot know it, so there it is null and the button waits.
const readTheme = (): Theme => (document.documentElement.classList.contains("dark") ? "dark" : "light");

function onThemeChange(notify: () => void) {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

export function ThemeToggle() {
  const theme = useSyncExternalStore<Theme | null>(onThemeChange, readTheme, () => null);

  if (!theme) {
    return <div aria-hidden="true" className="h-9 w-[4.5rem] shrink-0 rounded-full border border-border bg-card" />;
  }

  return (
    <Button
      aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
      variant="secondary"
      size="sm"
      className="w-[4.5rem] shrink-0 gap-1.5 rounded-full !px-0"
      onClick={() => {
        const nextTheme = theme === "light" ? "dark" : "light";
        document.documentElement.classList.toggle("dark", nextTheme === "dark");
        window.localStorage.setItem("sap-theme", nextTheme);
      }}
    >
      {theme === "light" ? <MoonStar className="h-4 w-4" aria-hidden="true" /> : <SunMedium className="h-4 w-4" aria-hidden="true" />}
      {theme === "light" ? "Dark" : "Light"}
    </Button>
  );
}
