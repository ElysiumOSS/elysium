import { describe, expect, test } from "bun:test";
import { envelopeDsn, parseDsn, tunnelResponseHeaders, tunnelTarget } from "../src/lib/sentry-tunnel";

const DSN = "https://publickey@o123456.ingest.us.sentry.io/4507654321";
const allowed = parseDsn(DSN);
const encoder = new TextEncoder();

/** An envelope: a JSON header line, then item lines (which may hold binary data). */
function envelope(header: object, ...rest: (string | Uint8Array)[]): Uint8Array {
	const parts = [encoder.encode(`${JSON.stringify(header)}\n`), ...rest.map((r) => (typeof r === "string" ? encoder.encode(r) : r))];
	const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
	let offset = 0;
	for (const p of parts) {
		out.set(p, offset);
		offset += p.byteLength;
	}
	return out;
}

describe("parseDsn", () => {
	test("reads the ingest host and numeric project id", () => {
		expect(allowed).toEqual({ host: "o123456.ingest.us.sentry.io", projectId: "4507654321" });
	});

	test("rejects missing, malformed, non-https or non-numeric DSNs", () => {
		for (const bad of [undefined, "", "nope", "http://k@o1.ingest.sentry.io/1", "https://k@o1.ingest.sentry.io/a/b"]) {
			expect(parseDsn(bad)).toBeNull();
		}
	});
});

describe("envelopeDsn", () => {
	test("reads the dsn from the header line, even when later items are binary", () => {
		const binary = new Uint8Array([0x1f, 0x8b, 0x0a, 0xff, 0x00, 0x0a]);
		expect(envelopeDsn(envelope({ dsn: DSN }, '{"type":"replay_recording"}\n', binary))).toBe(DSN);
	});

	test("returns null without a JSON header or dsn", () => {
		expect(envelopeDsn(encoder.encode("not json\n{}"))).toBeNull();
		expect(envelopeDsn(envelope({ sdk: {} }))).toBeNull();
	});
});

describe("tunnelTarget", () => {
	test("forwards an envelope for this site's own project to Sentry", () => {
		expect(tunnelTarget(envelope({ dsn: DSN }, "{}"), allowed)?.href).toBe(
			"https://o123456.ingest.us.sentry.io/api/4507654321/envelope/",
		);
	});

	test("refuses envelopes for any other host or project", () => {
		const others = [
			"https://k@evil.example/4507654321",
			"https://k@127.0.0.1:18443/42/../../any/path",
			"https://publickey@o123456.ingest.us.sentry.io/999",
			"https://publickey@o123456.ingest.us.sentry.io.evil.example/4507654321",
		];
		for (const dsn of others) expect(tunnelTarget(envelope({ dsn }), allowed)).toBeNull();
	});

	test("refuses everything when the site has no DSN configured", () => {
		expect(tunnelTarget(envelope({ dsn: DSN }), null)).toBeNull();
	});
});

describe("tunnelResponseHeaders", () => {
	test("passes Sentry's rate-limit headers so the SDK backs off, and nothing else", () => {
		const out = tunnelResponseHeaders(
			new Headers({ "x-sentry-rate-limits": "60:error:organization", "retry-after": "60", "set-cookie": "a=b", "content-type": "text/html" }),
		);
		expect(out.get("x-sentry-rate-limits")).toBe("60:error:organization");
		expect(out.get("retry-after")).toBe("60");
		expect(out.has("set-cookie")).toBe(false);
		expect(out.has("content-type")).toBe(false);
	});
});
