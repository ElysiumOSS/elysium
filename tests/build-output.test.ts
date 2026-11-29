import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { PAGE_CACHE_SECONDS } from "../src/lib/page-cache";
import { SECURITY_HEADERS } from "../src/lib/security-headers";
import {
	MAX_ROUTE_SRC_LENGTH,
	STATIC_CONTENT_TYPES,
	type VercelOverride,
	type VercelRoute,
} from "../src/lib/vercel-static-headers";

// Checks what `bun run build` wrote. Skipped until a build exists; rebuild after changing the
// source, or these read the previous build.
const root = new URL("../", import.meta.url);
const STATIC_DIRS = ["dist/client", ".vercel/output/static"].filter((dir) => existsSync(new URL(dir, root)));
const VERCEL_CONFIG = new URL(".vercel/output/config.json", root);
const VERCEL_STATIC = new URL(".vercel/output/static/", root);
const ISR_PRERENDER_CONFIG = new URL(".vercel/output/functions/_isr.prerender-config.json", root);

// The <script> types a browser runs (https://html.spec.whatwg.org/multipage/scripting.html#prepare-the-script-element).
// Any other type, such as application/ld+json, is a data block that CSP does not govern.
const JAVASCRIPT_TYPES = new Set([
	"",
	"module",
	"importmap",
	"speculationrules",
	"text/javascript",
	"application/javascript",
	"application/ecmascript",
	"application/x-ecmascript",
	"application/x-javascript",
	"text/ecmascript",
	"text/jscript",
	"text/livescript",
	"text/x-ecmascript",
	"text/x-javascript",
]);

function isExecutableType(attributes: string): boolean {
	const type = attributes.match(/\stype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
	const value = (type?.[1] ?? type?.[2] ?? type?.[3] ?? "").trim().toLowerCase();
	return JAVASCRIPT_TYPES.has(value) || /^text\/javascript1\.[0-5]$/.test(value);
}

/** Everything in the HTML that only runs with script-src 'unsafe-inline'. */
function inlineScripts(html: string): string[] {
	const found: string[] = [];
	for (const [, attributes = "", body = ""] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi)) {
		if (/\ssrc\s*=/i.test(attributes) || !isExecutableType(attributes)) continue;
		found.push(`<script${attributes}>${body.trim().slice(0, 80)}`);
	}
	for (const [handler] of html.matchAll(/<[a-z][^>]*?\son[a-z]+\s*=/gi)) found.push(handler.slice(-80));
	for (const [url] of html.matchAll(/\s(?:href|src|action)\s*=\s*["']?\s*javascript:/gi)) found.push(url);
	return found;
}

describe("inlineScripts", () => {
	test("finds inline classic and module scripts (any case, loose end tags), event handlers and javascript: URLs", () => {
		const html = `<script>a()</script><script type="module">b()</script><button onclick="c()"></button><a href="javascript:d()">x</a><SCRIPT>e()</SCRIPT ><script>f()</script\n>`;
		expect(inlineScripts(html)).toHaveLength(6);
	});

	test("ignores external scripts and JSON-LD", () => {
		const html = `<script src="/_astro/a.js"></script><script type="module" src="/_astro/b.js"></script><script type="application/ld+json">{"@type":"Organization"}</script>`;
		expect(inlineScripts(html)).toEqual([]);
	});
});

describe.skipIf(STATIC_DIRS.length === 0)("built pages", () => {
	test("have no inline script, event handler or javascript: URL the CSP would block", async () => {
		const offenders: string[] = [];
		for (const dir of STATIC_DIRS) {
			for await (const file of new Bun.Glob("**/*.html").scan({ cwd: new URL(dir, root).pathname })) {
				const html = await Bun.file(new URL(`${dir}/${file}`, root)).text();
				offenders.push(...inlineScripts(html).map((found) => `${dir}/${file}: ${found}`));
			}
		}
		expect(offenders).toEqual([]);
	});

	test("have JSON-LD that parses as JSON and has no '<' that could end its <script> element", async () => {
		const blocks: string[] = [];
		for (const dir of STATIC_DIRS) {
			for await (const file of new Bun.Glob("**/*.html").scan({ cwd: new URL(dir, root).pathname })) {
				const html = await Bun.file(new URL(`${dir}/${file}`, root)).text();
				for (const [, body = ""] of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script/gi)) {
					blocks.push(body);
				}
			}
		}
		expect(blocks.length).toBeGreaterThan(0);
		for (const body of blocks) {
			expect(body).not.toContain("<");
			expect(() => JSON.parse(body)).not.toThrow();
		}
	});
});

const vercelConfig: { routes?: VercelRoute[]; overrides?: Record<string, VercelOverride> } = existsSync(VERCEL_CONFIG)
	? await Bun.file(VERCEL_CONFIG).json()
	: {};
const routes: VercelRoute[] = vercelConfig.routes ?? [];

describe.skipIf(routes.length === 0 || !existsSync(VERCEL_STATIC))("built Vercel routes", () => {
	const filesystem = routes.findIndex((route) => route.handle === "filesystem");
	const headerRoutes = routes.slice(0, filesystem).filter((route) => route.headers?.["Content-Security-Policy"]);

	test("routes before the filesystem check give static files the security headers", () => {
		expect(headerRoutes.length).toBeGreaterThan(0);
		for (const route of headerRoutes) {
			expect(route.headers).toEqual({ ...SECURITY_HEADERS });
			expect(route.continue).toBe(true);
			expect(route.src?.length).toBeLessThanOrEqual(MAX_ROUTE_SRC_LENGTH);
		}
	});

	test("each file in .vercel/output/static matches exactly one of them, and no page the function renders does", async () => {
		const patterns = headerRoutes.map((route) => new RegExp(route.src ?? "^$"));
		const matches = (path: string) => patterns.filter((pattern) => pattern.test(path)).length;
		const wrong: string[] = [];
		for await (const file of new Bun.Glob("**/*").scan({ cwd: VERCEL_STATIC.pathname, dot: true })) {
			if (matches(`/${file}`) !== 1) wrong.push(file);
		}
		expect(wrong).toEqual([]);
		for (const path of ["/", "/about", "/support", "/api/health", "/api/hog/static/array.js", "/_image"]) {
			expect({ path, matches: matches(path) }).toEqual({ path, matches: 0 });
		}
	});

	test("the 404.html fallback carries the security headers", () => {
		const fallback = routes.find((route) => route.dest === "/404.html" && route.status === 404);
		expect(fallback?.headers).toEqual({ ...SECURITY_HEADERS });
	});

	test("the files in STATIC_CONTENT_TYPES are built and have their Content-Type set", async () => {
		for (const [file, contentType] of Object.entries(STATIC_CONTENT_TYPES)) {
			expect({ file, exists: await Bun.file(new URL(file, VERCEL_STATIC)).exists() }).toEqual({ file, exists: true });
			expect({ file, contentType: vercelConfig.overrides?.[file]?.contentType }).toEqual({ file, contentType });
		}
	});

	test("no route the function serves sets a header, so the middleware's are the only copy", () => {
		const servedByFunction = (route: VercelRoute) => route.dest === "_render" || route.dest?.startsWith("/_isr?");
		expect(routes.filter((route) => servedByFunction(route) && route.headers)).toEqual([]);
	});

	test("pages go through the ISR function and API routes never do", () => {
		const destFor = (path: string) =>
			routes
				.slice(filesystem + 1)
				.find((route) => !route.continue && route.src !== undefined && new RegExp(route.src).test(path))?.dest;
		for (const path of ["/", "/about", "/support"]) {
			expect({ path, isr: destFor(path)?.startsWith("/_isr?") }).toEqual({ path, isr: true });
		}
		for (const path of ["/api/hog/e", "/api/hog/static/array.js", "/api/sentry-tunnel", "/api/health", "/api/version"]) {
			expect({ path, dest: destFor(path) }).toEqual({ path, dest: "_render" });
		}
	});
});

describe.skipIf(!existsSync(ISR_PRERENDER_CONFIG))("built ISR function", () => {
	test("keeps pages for PAGE_CACHE_SECONDS and leaves visitors' query strings out of the cache key", async () => {
		const config: { expiration?: unknown; allowQuery?: unknown; passQuery?: unknown } = await Bun.file(ISR_PRERENDER_CONFIG).json();
		expect(config.expiration).toBe(PAGE_CACHE_SECONDS);
		// An array (not undefined) means only these parameters are part of the key; they are the
		// adapter's own routing parameters, which its route rewrite always sets.
		expect(config.allowQuery).toEqual(["x_astro_path", "x_astro_path_token"]);
	});
});
