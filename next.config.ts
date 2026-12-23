import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

// Next.js Fast Refresh (dev) compiles modules through eval(), which requires
// 'unsafe-eval' in the script-src directive. We allow it ONLY in development.
// 'unsafe-inline' stays in production: Next.js boots each page with inline scripts,
// and the app never renders HTML written by a visitor.
const isDev = process.env.NODE_ENV !== "production";

const scriptSrc = isDev
  ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
  : "script-src 'self' 'unsafe-inline'";

const contentSecurityPolicy = [
  "default-src 'self'",
  "img-src 'self' data:",
  scriptSrc,
  "style-src 'self' 'unsafe-inline'",
  // Error reports go from the browser to Better Stack Errors.
  "connect-src 'self' https://*.betterstackdata.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ") + ";";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Otherwise `next dev` writes an AGENTS.md file into the repository. Each option stops one part of it. The
  // second also turns off the notices about Next.js updates; the deployment checklist asks for `npm audit` instead.
  agentRules: false,
  experimental: { agentUpgrade: false },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
        ],
      },
    ];
  },
};

// Error tracking (Better Stack Errors, through the Sentry SDK). No source map upload, no release
// management and no telemetry about the build, so it needs no account or token.
export default withSentryConfig(nextConfig, {
  silent: true,
  telemetry: false,
  sourcemaps: { disable: true },
  release: { create: false, finalize: false },
  // In a hosted build only, the SDK adds a route that forwards error reports through this app. The browser
  // already sends them straight to Better Stack, so it would be one more public endpoint for nothing.
  // Known warning: this version calls `tunnelRoute` deprecated as soon as it is set, and `silent` above hides
  // that message. Leaving it out is not a no: the hosted build would add the route.
  tunnelRoute: false,
});
