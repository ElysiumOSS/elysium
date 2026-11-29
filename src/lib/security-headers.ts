/**
 * Copyright 2025 Elysium OSS
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * The security headers every response carries. src/middleware.ts sets them on everything the
 * server renders (and on every page `astro dev` serves); astro.config.mjs writes the same values
 * into .vercel/output/config.json for the files Vercel serves without the function.
 *
 * script-src is only 'self': the pages have no inline scripts (Astro is told not to inline its
 * bundled scripts, and PostHog's snippet is a bundled module). Analytics and error reports go
 * through same-origin proxies (/api/hog, /api/sentry-tunnel, /_vercel/insights), so no
 * third-party host is allowed anywhere.
 */
const CSP_DIRECTIVES = [
	"default-src 'self'",
	// No inline scripts and no third-party scripts. JSON-LD is a data block, which CSP does not govern.
	"script-src 'self'",
	// Astro inlines small stylesheets and PostHog surveys inject styles.
	"style-src 'self' 'unsafe-inline'",
	// Project cards show each repo's https og:image from any host; the background grain is a data: SVG.
	"img-src 'self' data: https:",
	// PostHog, Sentry and Vercel Analytics all send to this origin.
	"connect-src 'self'",
	// Sentry Replay compresses in a worker it starts from a blob: URL.
	"worker-src 'self' blob:",
	"object-src 'none'",
	"base-uri 'self'",
	"form-action 'self'",
	"frame-ancestors 'none'",
];

export const CONTENT_SECURITY_POLICY = CSP_DIRECTIVES.join("; ");

/**
 * Vercel's default for a custom domain is max-age=63072000 (two years) for that host only; this
 * keeps the two years and covers every subdomain too. Every name under the domain must answer
 * over HTTPS, so check that a new subdomain does before pointing it at another host.
 *
 * No `preload`: getting a domain into the browsers' preload lists is quick, but taking it out
 * takes months, so add it only once every subdomain is certain to stay HTTPS.
 */
export const STRICT_TRANSPORT_SECURITY = "max-age=63072000; includeSubDomains";

export const SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
	"Strict-Transport-Security": STRICT_TRANSPORT_SECURITY,
	"Content-Security-Policy": CONTENT_SECURITY_POLICY,
	"X-Frame-Options": "DENY",
	"X-Content-Type-Options": "nosniff",
	"Referrer-Policy": "strict-origin-when-cross-origin",
	"Permissions-Policy": "geolocation=(), microphone=(), camera=()",
});
