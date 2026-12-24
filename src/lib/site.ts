// Public address used in canonical links, robots.txt and the sitemap. The default is the live demo, so
// a deploy without APP_BASE_URL still points search engines to a page that exists.
export const SITE_URL = (process.env.APP_BASE_URL || "https://social-automation-platform.vercel.app").replace(/\/+$/, "");
