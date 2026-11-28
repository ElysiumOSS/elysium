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
import { parseDsn, tunnelResponseHeaders, tunnelTarget } from "@/lib/sentry-tunnel";

/** This site's own Sentry project; envelopes for anything else are refused. */
const ALLOWED = parseDsn(import.meta.env.PUBLIC_SENTRY_DSN);

export const POST: APIRoute = async ({ request }) => {
	const envelope = new Uint8Array(await request.arrayBuffer());
	const target = tunnelTarget(envelope, ALLOWED);
	if (!target) return new Response(null, { status: 400 });

	try {
		const upstream = await fetch(target, {
			method: "POST",
			headers: { "Content-Type": "application/x-sentry-envelope" },
			body: envelope,
			redirect: "manual",
		});
		return new Response(null, { status: upstream.status, headers: tunnelResponseHeaders(upstream.headers) });
	} catch (error) {
		console.error("Error tunneling Sentry request:", error);
		return new Response(null, { status: 502 });
	}
};
