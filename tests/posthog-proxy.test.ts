import { describe, expect, test } from "bun:test";
import {
	forwardedRequestHeaders,
	passedResponseHeaders,
	posthogOrigins,
	upstreamUrl,
} from "../src/lib/posthog-proxy";

const origins = posthogOrigins(undefined);

describe("posthogOrigins", () => {
	test("defaults to PostHog US and its asset host", () => {
		expect(origins).toEqual({
			api: "https://us.i.posthog.com",
			assets: "https://us-assets.i.posthog.com",
		});
	});

	test("accepts a configured PostHog host", () => {
		expect(posthogOrigins("https://eu.i.posthog.com").api).toBe("https://eu.i.posthog.com");
	});

	test("ignores a configured host that is not https on posthog.com", () => {
		for (const bad of ["http://us.i.posthog.com", "https://evil.example", "https://posthog.com.evil.example", "not a url"]) {
			expect(posthogOrigins(bad).api).toBe("https://us.i.posthog.com");
		}
	});
});

describe("upstreamUrl", () => {
	test("maps API paths to the API host and keeps the query", () => {
		expect(upstreamUrl("e/", "?ip=1&_=2", origins)?.href).toBe("https://us.i.posthog.com/e/?ip=1&_=2");
		expect(upstreamUrl("flags/", "", origins)?.href).toBe("https://us.i.posthog.com/flags/");
	});

	test("maps static paths to the asset host", () => {
		expect(upstreamUrl("static/array.js", "", origins)?.href).toBe(
			"https://us-assets.i.posthog.com/static/array.js",
		);
	});

	test("never leaves PostHog, whatever the path looks like", () => {
		const attacks = [
			"http:evil.example/x",
			"https:evil.example/x",
			"//evil.example/x",
			"data:text/html,<script>alert(1)</script>",
			"javascript:alert(1)",
			"ftp:evil.example/x",
			"\\\\evil.example/x",
			"../../../../evil",
			"%2F%2Fevil.example/x",
			"http://127.0.0.1:8080/",
		];
		for (const path of attacks) {
			const url = upstreamUrl(path, "", origins);
			expect(url === null || url.origin === origins.api || url.origin === origins.assets).toBe(true);
		}
	});
});

describe("forwardedRequestHeaders", () => {
	test("forwards only the headers PostHog needs", () => {
		const incoming = new Headers({
			accept: "*/*",
			"content-type": "text/plain",
			"user-agent": "UA",
			"x-forwarded-for": "203.0.113.7",
			cookie: "session=secret",
			authorization: "Bearer secret",
			"x-vercel-oidc-token": "secret",
			host: "elysium.tools",
		});
		const out = forwardedRequestHeaders(incoming);
		expect(out.get("content-type")).toBe("text/plain");
		expect(out.get("user-agent")).toBe("UA");
		expect(out.get("x-forwarded-for")).toBe("203.0.113.7");
		for (const dropped of ["cookie", "authorization", "x-vercel-oidc-token", "host"]) {
			expect(out.has(dropped)).toBe(false);
		}
	});
});

describe("passedResponseHeaders", () => {
	test("passes content and caching headers and drops the rest", () => {
		const upstream = new Headers({
			"content-type": "application/javascript",
			"cache-control": "public, max-age=3600",
			etag: '"abc"',
			"set-cookie": "a=b",
			"service-worker-allowed": "/",
			"access-control-allow-origin": "*",
			location: "https://evil.example",
			"content-encoding": "gzip",
		});
		const out = passedResponseHeaders(upstream);
		expect(out.get("content-type")).toBe("application/javascript");
		expect(out.get("cache-control")).toBe("public, max-age=3600");
		expect(out.get("etag")).toBe('"abc"');
		for (const dropped of ["set-cookie", "service-worker-allowed", "access-control-allow-origin", "location", "content-encoding"]) {
			expect(out.has(dropped)).toBe(false);
		}
	});
});
