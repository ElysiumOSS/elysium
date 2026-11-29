import { afterAll, afterEach, describe, expect, mock, test } from "bun:test";
import type { APIContext } from "astro";
import {
	forwardedRequestHeaders,
	passedResponseHeaders,
	posthogOrigins,
	proxyAccess,
	upstreamUrl,
} from "../src/lib/posthog-proxy";

const origins = posthogOrigins(undefined);

// Synthetic project keys, built at run time so they never look like a committed key.
const KEY = ["phc", "site", "project", "key"].join("_");
const OTHER = ["phc", "someone", "elses", "key"].join("_");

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

describe("proxyAccess", () => {
	const allowed = (path: string, method: string, search = "") => proxyAccess(path, method, search, KEY).status === 200;

	test("allows every request posthog-js makes for this site", () => {
		const requests: [string, string, string?][] = [
			["static/array.js", "GET"],
			["static/array.js", "HEAD"],
			["static/web-vitals.js", "GET", "?v=1.455.4"],
			["static/toolbar.js", "GET", "?v=1.455.4&t=1764400000000"],
			["static/1.455.4/surveys.js", "GET"],
			[`array/${KEY}/config`, "GET"],
			[`array/${KEY}/config.js`, "GET"],
			["e", "POST", "?ip=0&_=1&ver=1.455.4&compression=gzip-js"],
			["e/", "POST"],
			["i/v0/e", "POST", "?ip=0&_=1&ver=1.455.4&compression=gzip-js"],
			["i/v0/e/", "POST"],
			["flags", "POST", "?v=2&config=true"],
			["flags/", "POST"],
			["s", "POST"],
			["api/surveys", "GET", `?token=${KEY}`],
			["api/product_tours/", "GET", `?token=${KEY}&_=1`],
			["i/v1/logs", "POST", `?token=${KEY}`],
			["/static/array.js", "GET"],
		];
		for (const [path, method, search] of requests) {
			expect({ path, method, allowed: allowed(path, method, search) }).toEqual({ path, method, allowed: true });
		}
	});

	test("refuses another project's configuration and data with 404", () => {
		const requests: [string, string, string?][] = [
			[`array/${OTHER}/config.js`, "GET"],
			[`array/${OTHER}/config`, "GET"],
			["api/surveys", "GET", `?token=${OTHER}`],
			["api/surveys", "GET"],
			["api/surveys", "GET", `?token=${KEY}&token=${OTHER}`],
			["api/product_tours", "GET", `?token=${OTHER}`],
			["i/v1/logs", "POST", `?token=${OTHER}`],
		];
		for (const [path, method, search = ""] of requests) {
			expect({ path, search, access: proxyAccess(path, method, search, KEY) }).toEqual({ path, search, access: { status: 404 } });
		}
	});

	test("refuses every token-bearing path when the site has no project key", () => {
		for (const key of [undefined, ""]) {
			expect(proxyAccess(`array/${KEY}/config`, "GET", "", key)).toEqual({ status: 404 });
			expect(proxyAccess("api/surveys", "GET", "?token=", key)).toEqual({ status: 404 });
			expect(proxyAccess("static/array.js", "GET", "", key)).toEqual({ status: 200 });
		}
	});

	test("refuses paths posthog-js doesn't use here with 404", () => {
		const paths = [
			"",
			"static/",
			"static/array.css",
			"static/a/b/c.js",
			"static/../e",
			"static/..%2Fe.js",
			`site_app/1/${KEY}/abc`,
			`site_app/1/${OTHER}/abc`,
			"decide",
			"decide/",
			"batch/",
			"engage/",
			"capture/",
			"track/",
			"e/x",
			"api/projects/1/insights",
			`array/${KEY}/config.js/extra`,
			`array/${KEY}/other.js`,
			`flags/../array/${OTHER}/config.js`,
			"http:evil.example/x",
			"//evil.example/x",
		];
		for (const path of paths) {
			expect({ path, access: proxyAccess(path, "GET", "", KEY) }).toEqual({ path, access: { status: 404 } });
			expect({ path, access: proxyAccess(path, "POST", "", KEY) }).toEqual({ path, access: { status: 404 } });
		}
		for (const path of ["api/web_experiments", "api/early_access_features"]) {
			expect(proxyAccess(path, "GET", `?token=${KEY}`, KEY)).toEqual({ status: 404 });
		}
		expect(proxyAccess("i/v1/metrics", "POST", `?token=${KEY}`, KEY)).toEqual({ status: 404 });
	});

	test("matches the snippet's options: no site apps or web experiments, which the allow-list leaves out", async () => {
		const snippet = await Bun.file(new URL("../src/scripts/posthog.js", import.meta.url)).text();
		expect(snippet).toContain('api_host: "/api/hog"');
		expect(snippet).not.toContain("opt_in_site_apps");
		expect(snippet).not.toContain("disable_web_experiments");
	});

	test("answers a listed path with the wrong method with 405 and the methods it takes", () => {
		expect(proxyAccess("e/", "GET", "", KEY)).toEqual({ status: 405, allow: "POST" });
		expect(proxyAccess("flags", "PUT", "", KEY)).toEqual({ status: 405, allow: "POST" });
		expect(proxyAccess("static/array.js", "POST", "", KEY)).toEqual({ status: 405, allow: "GET, HEAD" });
		expect(proxyAccess(`array/${KEY}/config.js`, "OPTIONS", "", KEY)).toEqual({ status: 405, allow: "GET, HEAD" });
	});
});

describe("/api/hog/* route", async () => {
	const realFetch = globalThis.fetch;
	const realKey = process.env.PUBLIC_POSTHOG_KEY;
	const realHost = process.env.PUBLIC_POSTHOG_HOST;
	process.env.PUBLIC_POSTHOG_KEY = KEY;
	delete process.env.PUBLIC_POSTHOG_HOST;
	const route = await import("../src/pages/api/hog/[...path]");

	afterEach(() => {
		globalThis.fetch = realFetch;
	});

	afterAll(() => {
		if (realKey === undefined) delete process.env.PUBLIC_POSTHOG_KEY;
		else process.env.PUBLIC_POSTHOG_KEY = realKey;
		if (realHost !== undefined) process.env.PUBLIC_POSTHOG_HOST = realHost;
	});

	function stubUpstream() {
		const fetchMock = mock(async () => new Response("{}", { headers: { "content-type": "application/json" } }));
		globalThis.fetch = fetchMock as unknown as typeof fetch;
		return fetchMock;
	}

	function call(path: string, init: RequestInit & { search?: string } = {}) {
		const request = new Request(`https://elysium.tools/api/hog/${path}${init.search ?? ""}`, init);
		return route.ALL({ request, params: { path } } as unknown as APIContext);
	}

	test("never contacts PostHog for a path outside the allow-list", async () => {
		const fetchMock = stubUpstream();
		for (const path of [`array/${OTHER}/config.js`, "decide", "api/projects/1/insights"]) {
			expect((await call(path)).status).toBe(404);
		}
		expect((await call("e", { method: "GET" })).status).toBe(405);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	test("forwards the site's own requests to PostHog", async () => {
		const fetchMock = stubUpstream();

		expect((await call(`array/${KEY}/config`)).status).toBe(200);
		expect((await call("static/array.js")).status).toBe(200);
		expect((await call("i/v0/e", { method: "POST", body: "data", search: "?compression=gzip-js" })).status).toBe(200);

		const urls = fetchMock.mock.calls.map(([url]) => String(url));
		expect(urls).toEqual([
			`https://us.i.posthog.com/array/${KEY}/config`,
			"https://us-assets.i.posthog.com/static/array.js",
			"https://us.i.posthog.com/i/v0/e?compression=gzip-js",
		]);
	});
});
