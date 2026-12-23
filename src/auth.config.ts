import type { NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import type { UserRole } from "@/lib/types";
import { findDemoAccountByEmail, isDemoAccessEnabled, resolveDemoAccount } from "@/server/auth/policy";

/**
 * Auth.js configuration for the one-click demo access.
 *
 * The browser only sends which demo account it wants. The decision is made here, on the server: the
 * switch must be on and the account must be in the closed list. The same two checks run again every
 * time a session is read, so turning the switch off also ends the sessions that were already open.
 */
export const authConfig = {
  session: {
    strategy: "jwt",
    maxAge: 60 * 60 * 24,
  },
  pages: {
    signIn: "/login",
  },
  providers: [
    Credentials({
      name: "Demo access",
      credentials: {
        role: {},
      },
      authorize: async (credentials) => {
        const account = resolveDemoAccount(credentials?.role);
        if (!account) {
          return null;
        }

        return {
          id: `demo-${account.role}`,
          email: account.email,
          name: account.name,
          role: account.role,
        };
      },
    }),
  ],
  callbacks: {
    jwt({ token }) {
      const account = isDemoAccessEnabled() ? findDemoAccountByEmail(token.email) : null;
      if (!account) {
        return null;
      }

      // The role comes from the list, never from what an old token says.
      token.role = account.role;
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        // No default: a session without a role gets nothing (server/auth/guard.ts).
        session.user.role = token.role as UserRole | undefined;
      }

      return session;
    },
  },
} satisfies NextAuthConfig;
