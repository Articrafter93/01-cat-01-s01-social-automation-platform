import Link from "next/link";
import { DEMO_BRAND, DEMO_NOTICE } from "@/lib/brand";
import { cn } from "@/lib/utils";

export function DemoFooter({ className }: { className?: string }) {
  return (
    <footer className={cn("text-center text-xs leading-6 text-muted-foreground", className)}>
      {DEMO_BRAND} · {DEMO_NOTICE} ·{" "}
      <Link href="/privacy" className="font-medium text-foreground underline underline-offset-4">
        Privacy
      </Link>
    </footer>
  );
}
