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
 * Rules for the Sentry tunnel at /api/sentry-tunnel (src/pages/api/sentry-tunnel.ts), following
 * Sentry's tunnel guidance: an envelope is forwarded only when its header names this site's own
 * DSN (PUBLIC_SENTRY_DSN), and the upstream URL is built from that configured DSN, never from the
 * request. Envelopes are handled as bytes because Replay items are binary.
 */

export interface SentryTarget {
	readonly host: string;
	readonly projectId: string;
}

/** The ingest host and numeric project id of an https DSN, or null. */
export function parseDsn(dsn: string | undefined): SentryTarget | null {
	if (!dsn) return null;
	try {
		const url = new URL(dsn);
		const projectId = url.pathname.replace(/^\/+/, "");
		if (url.protocol !== "https:" || !/^\d+$/.test(projectId)) return null;
		return { host: url.host, projectId };
	} catch {
		return null;
	}
}

const NEWLINE = 0x0a;

/** The `dsn` from an envelope's first (JSON header) line, or null. */
export function envelopeDsn(envelope: Uint8Array): string | null {
	const end = envelope.indexOf(NEWLINE);
	const header = new TextDecoder().decode(end === -1 ? envelope : envelope.subarray(0, end));
	try {
		const parsed: unknown = JSON.parse(header);
		const dsn = (parsed as { dsn?: unknown } | null)?.dsn;
		return typeof dsn === "string" ? dsn : null;
	} catch {
		return null;
	}
}

/** Where to forward an envelope: this site's Sentry project, or null to refuse it. */
export function tunnelTarget(envelope: Uint8Array, allowed: SentryTarget | null): URL | null {
	if (!allowed) return null;
	const target = parseDsn(envelopeDsn(envelope) ?? undefined);
	if (!target || target.host !== allowed.host || target.projectId !== allowed.projectId) return null;
	return new URL(`https://${allowed.host}/api/${allowed.projectId}/envelope/`);
}

/** Sentry's back-off headers: the browser SDK reads them to stop sending while rate-limited. */
const PASSED_RESPONSE_HEADERS = ["x-sentry-rate-limits", "retry-after"];

/** The upstream headers the tunnel passes back: only Sentry's back-off headers. */
export function tunnelResponseHeaders(upstream: Headers): Headers {
	const out = new Headers();
	for (const name of PASSED_RESPONSE_HEADERS) {
		const value = upstream.get(name);
		if (value !== null) out.set(name, value);
	}
	return out;
}
