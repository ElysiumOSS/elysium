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
 * like `http:evil.example/x` or `data:text/html,...` stays on PostHog. Only the headers PostHog
 * needs go up (never cookies or platform tokens), and only content and caching headers come back
 * (never Set-Cookie, Service-Worker-Allowed, CORS or redirects).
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

/** Methods the PostHog JS SDK uses. */
export const PROXIED_METHODS = new Set(["GET", "HEAD", "POST"]);
