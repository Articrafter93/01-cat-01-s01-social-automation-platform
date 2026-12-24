import type { UserRole } from "@/lib/types";

// The closed list of demo accounts, shared by the login page and by the server-side check in
// auth.config.ts, so the two cannot drift. There is no password: entering is one click, it works only
// while the demo switch is on, and it can never reach a real backend (server/auth/policy.ts).
export interface DemoAccount {
  role: UserRole;
  email: string;
  name: string;
  label: string;
  description: string;
}

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  {
    role: "editor",
    email: "editor@example.com",
    name: "Demo Editor",
    label: "Editor",
    description: "Creates publications, edits the drafts and asks for approval.",
  },
  {
    role: "approver",
    email: "approver@example.com",
    name: "Demo Approver",
    label: "Approver",
    description: "Approves, rejects and retries. Follows every step.",
  },
  {
    role: "admin",
    email: "admin@example.com",
    name: "Demo Admin",
    label: "Admin",
    description: "Everything above, plus connections and templates.",
  },
];
