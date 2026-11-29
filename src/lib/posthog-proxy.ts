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
 * Rules for the same-origin PostHog proxy at /api/hog/* (src/pages/api/hog/[...path].ts).
 *
 * The proxy exists so ad blockers don't drop analytics. It must only ever talk to PostHog: the
 * request path is set as a pathname on a fixed PostHog origin, never resolved as a URL, so a path
 * like `http:evil.example/x` or `data:text/html,...` stays on PostHog. Only the paths in
 * {@link PROXY_ROUTES} are forwarded, and any path or query that names a project must name this
 * site's. Only the headers PostHog needs go up (never cookies or platform tokens), and only content
 * and caching headers come back (never Set-Cookie, Service-Worker-Allowed, CORS or redirects).
 */

const DEFAULT_API_ORIGIN = "https://us.i.posthog.com";

export interface PosthogOrigins {
	/** Event, flag and config endpoints, e.g. https://us.i.posthog.com. */
	readonly api: string;
	/** Static assets such as /static/array.js, e.g. https://us-assets.i.posthog.com. */
	readonly assets: string;
}

/** The PostHog origins to proxy to: a configured https *.posthog.com host, else PostHog US. */
export function posthogOrigins(configured: string | undefined): PosthogOrigins {
	const api = posthogOrigin(configured) ?? DEFAULT_API_ORIGIN;
	return { api, assets: api.replace(".i.posthog.com", "-assets.i.posthog.com") };
}

function posthogOrigin(value: string | undefined): string | null {
	if (!value) return null;
	try {
		const url = new URL(value);
		const onPosthog = url.hostname === "posthog.com" || url.hostname.endsWith(".posthog.com");
		return url.protocol === "https:" && onPosthog ? url.origin : null;
	} catch {
		return null;
	}
}

/**
 * The PostHog URL for a proxied path and query, or null if it would leave PostHog. Paths under
 * `static/` go to the asset host, everything else to the API host.
 */
export function upstreamUrl(path: string, search: string, origins: PosthogOrigins): URL | null {
	const relative = path.replace(/^[/\\]+/, "");
	const origin = relative.startsWith("static/") ? origins.assets : origins.api;
	const url = new URL(origin);
	url.pathname = `/${relative}`;
	url.search = search;
	return url.origin === origin ? url : null;
}

/** Request headers PostHog needs. x-forwarded-for carries the visitor IP that Vercel sets, for geolocation. */
const FORWARDED_REQUEST_HEADERS = ["accept", "accept-language", "content-type", "user-agent", "x-forwarded-for"];

/** Upstream response headers safe to pass back to the browser. */
const PASSED_RESPONSE_HEADERS = ["content-type", "cache-control", "etag", "last-modified", "vary"];

function pick(source: Headers, names: readonly string[]): Headers {
	const out = new Headers();
	for (const name of names) {
		const value = source.get(name);
		if (value !== null) out.set(name, value);
	}
	return out;
}

export const forwardedRequestHeaders = (incoming: Headers): Headers => pick(incoming, FORWARDED_REQUEST_HEADERS);

export const passedResponseHeaders = (upstream: Headers): Headers => pick(upstream, PASSED_RESPONSE_HEADERS);

const READ = Object.freeze(["GET", "HEAD"]);
const WRITE = Object.freeze(["POST"]);

export interface ProxyRoute {
	/** Matches the proxied path: no leading slash, and Astro drops a trailing one. */
	readonly path: RegExp;
	readonly methods: readonly string[];
	/**
	 * Where a project token appears, if it does: `path` is the first capture group of `path`,
	 * `query` is the `token` query parameter. Either must equal this site's PUBLIC_POSTHOG_KEY.
	 */
	readonly token?: "path" | "query";
}

/**
 * The requests the proxy forwards. These are the ones posthog-js (checked against 1.455.4, the
 * version PostHog serves as /static/array.js) makes with this site's init options in
 * src/scripts/posthog.js, plus those it starts making when a feature is switched on in the
 * PostHog project (surveys, product tours, console log capture). Everything else gets 404.
 *
 * Left out on purpose, because posthog-js only asks for them after a code change here: site apps
 * (`site_app/...`, loaded only with `opt_in_site_apps`), web experiments (`disable_web_experiments`
 * defaults to true), early access features (fetched only when code asks for them), metrics
 * (`i/v1/metrics`) and the legacy `decide/` endpoint, which `flags/` replaced. Session recording is
 * off in posthog.js, but `s/` stays so that turning it back on needs no change here.
 *
 * Token-bearing paths are pinned to this site's key, so the proxy never serves another project's
 * configuration, which for `config.js` is JavaScript that would run under this site's
 * `script-src 'self'`. The ingestion endpoints carry the token in the (compressed) body, which is
 * not inspected; they answer with JSON.
 */
export const PROXY_ROUTES: readonly ProxyRoute[] = Object.freeze([
	// PostHog's own bundles from the asset host: array.js, which the snippet loads, and the
	// extensions it loads on demand (static/web-vitals.js?v=..., or static/<version>/<name>.js).
	{ path: /^static\/(?:\d+\.\d+\.\d+(?:-[\w.]+)?\/)?\w[\w.-]*\.js$/, methods: READ },
	// Remote config: JSON (config) normally, JavaScript (config.js) only with opt_in_site_apps.
	{ path: /^array\/([^/]+)\/config(?:\.js)?$/, methods: READ, token: "path" },
	// Event ingestion (e/ until remote config names i/v0/e/), feature flags, session recordings.
	{ path: /^(?:e|i\/v0\/e|flags|s)\/?$/, methods: WRITE },
	// Surveys and product tours, fetched only when switched on in the project.
	{ path: /^api\/(?:surveys|product_tours)\/?$/, methods: READ, token: "query" },
	// Console log capture, only when switched on in the project.
	{ path: /^i\/v1\/logs\/?$/, methods: WRITE, token: "query" },
]);

export type ProxyAccess =
	| { readonly status: 200 }
	| { readonly status: 404 }
	| { readonly status: 405; readonly allow: string };

function tokenMatches(route: ProxyRoute, match: RegExpMatchArray, search: string, projectKey: string): boolean {
	if (route.token === "path") return match[1] === projectKey;
	if (route.token === "query") {
		const tokens = new URLSearchParams(search).getAll("token");
		return tokens.length > 0 && tokens.every((token) => token === projectKey);
	}
	return true;
}

/**
 * Whether the proxy forwards a request: 200 if a route in {@link PROXY_ROUTES} matches its path
 * (with this site's project token where the path or query names one) and method, 405 if a route
 * matches but not the method, else 404. Without a project key, no token-bearing path matches.
 */
export function proxyAccess(path: string, method: string, search: string, projectKey: string | undefined): ProxyAccess {
	const relative = path.replace(/^[/\\]+/, "");
	const key = projectKey ?? "";
	const route = PROXY_ROUTES.find((candidate) => {
		const match = relative.match(candidate.path);
		if (!match) return false;
		return candidate.token === undefined || (key !== "" && tokenMatches(candidate, match, search, key));
	});
	if (!route) return { status: 404 };
	if (!route.methods.includes(method)) return { status: 405, allow: route.methods.join(", ") };
	return { status: 200 };
}
