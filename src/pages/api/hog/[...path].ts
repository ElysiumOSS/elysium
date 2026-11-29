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

import type { APIRoute } from "astro";
import {
	forwardedRequestHeaders,
	passedResponseHeaders,
	posthogOrigins,
	proxyAccess,
	upstreamUrl,
} from "@/lib/posthog-proxy";

/** Same-origin PostHog proxy; the rules that keep it on PostHog live in @/lib/posthog-proxy. */
const ORIGINS = posthogOrigins(import.meta.env.PUBLIC_POSTHOG_HOST);

/** The project the site's own snippet uses; token-bearing paths must name it. */
const PROJECT_KEY: string | undefined = import.meta.env.PUBLIC_POSTHOG_KEY;

export const ALL: APIRoute = async ({ request, params }) => {
	const path = params.path ?? "";
	const { search } = new URL(request.url);

	const access = proxyAccess(path, request.method, search, PROJECT_KEY);
	if (access.status === 404) return new Response(null, { status: 404 });
	if (access.status === 405) return new Response(null, { status: 405, headers: { Allow: access.allow } });

	const target = upstreamUrl(path, search, ORIGINS);
	if (!target) return new Response(null, { status: 400 });

	try {
		const upstream = await fetch(target, {
			method: request.method,
			headers: forwardedRequestHeaders(request.headers),
			body: request.method === "POST" ? await request.arrayBuffer() : undefined,
			redirect: "manual",
		});
		const headers = passedResponseHeaders(upstream.headers);
		headers.set("X-Content-Type-Options", "nosniff");
		return new Response(upstream.body, { status: upstream.status, headers });
	} catch (error) {
		console.error("Error proxying PostHog request:", error);
		return new Response(null, { status: 502 });
	}
};
