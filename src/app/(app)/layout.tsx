import type { Metadata } from "next";
import type { ReactNode } from "react";

// Everything in this group needs a session, so there is nothing here for a search engine.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function ProtectedLayout({ children }: { children: ReactNode }) {
  return children;
}
