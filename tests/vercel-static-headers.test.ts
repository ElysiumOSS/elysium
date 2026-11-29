import { describe, expect, test } from "bun:test";
import { SECURITY_HEADERS } from "../src/lib/security-headers";
import {
	MAX_ROUTE_SRC_LENGTH,
	STATIC_CONTENT_TYPES,
	staticFilesPatterns,
	type VercelOverride,
	type VercelRoute,
	withContentTypes,
	withStaticHeaders,
} from "../src/lib/vercel-static-headers";

// The shape @astrojs/vercel writes to .vercel/output/config.json.
const ADAPTER_ROUTES: VercelRoute[] = [
	{ src: "^/_astro(?:/(.*))$", headers: { "cache-control": "public, max-age=31536000, immutable" }, continue: true },
	{ handle: "filesystem" },
	{ src: "^/about/?$", dest: "_render" },
	{ src: "^/api/hog(?:/(.*?))?/?$", dest: "_render" },
	{ src: "^/$", dest: "_render" },
	{ src: "^/.*$", dest: "/404.html", status: 404 },
];
const FILES = ["404.html", "_astro/page.BJKMiHNA.js", "favicon.svg", "assets/images/og.jpg", "blog/index.html"];

describe("withStaticHeaders", () => {
	const routes = withStaticHeaders(ADAPTER_ROUTES, FILES, SECURITY_HEADERS);

	test("adds one header route for the static files, just before the filesystem check", () => {
		expect(routes).toHaveLength(ADAPTER_ROUTES.length + 1);
		expect(routes[0]).toEqual(ADAPTER_ROUTES[0] as VercelRoute);
		expect(routes[1]).toEqual({ src: staticFilesPatterns(FILES)[0], headers: { ...SECURITY_HEADERS }, continue: true });
		expect(routes[2]).toEqual({ handle: "filesystem" });
	});

	test("gives the 404.html fallback the headers too", () => {
		expect(routes.at(-1)).toEqual({ src: "^/.*$", dest: "/404.html", status: 404, headers: { ...SECURITY_HEADERS } });
	});

	test("leaves the routes the function serves alone, so the middleware's headers are the only ones", () => {
		expect(routes.filter((route) => route.dest === "_render")).toEqual(ADAPTER_ROUTES.filter((route) => route.dest === "_render"));
	});

	test("does not change the routes it was given", () => {
		expect(ADAPTER_ROUTES).toHaveLength(6);
		expect(ADAPTER_ROUTES.at(-1)?.headers).toBeUndefined();
	});

	test("refuses routes without a filesystem check or a 404.html fallback", () => {
		expect(() => withStaticHeaders(ADAPTER_ROUTES.slice(2), FILES, SECURITY_HEADERS)).toThrow(/filesystem/);
		expect(() => withStaticHeaders(ADAPTER_ROUTES.slice(0, -1), FILES, SECURITY_HEADERS)).toThrow(/404/);
	});

	test("refuses an empty file list rather than writing a pattern that matches /", () => {
		expect(() => withStaticHeaders(ADAPTER_ROUTES, [], SECURITY_HEADERS)).toThrow(/static files/);
	});

	test("splits the files across routes when one src would pass Vercel's length limit", () => {
		const many = Array.from({ length: 300 }, (_, i) => `_astro/component-${i}.astro_astro_type_script_index_0_lang.Abc123.js`);
		const split = withStaticHeaders(ADAPTER_ROUTES, many, SECURITY_HEADERS);
		const headerRoutes = split.slice(1, split.findIndex((route) => route.handle === "filesystem"));
		expect(headerRoutes.length).toBeGreaterThan(1);
		for (const route of headerRoutes) {
			expect(route.src?.length).toBeLessThanOrEqual(MAX_ROUTE_SRC_LENGTH);
			expect(route).toEqual({ src: route.src, headers: { ...SECURITY_HEADERS }, continue: true });
		}
		const patterns = headerRoutes.map((route) => new RegExp(route.src ?? "^$"));
		expect(many.filter((file) => patterns.filter((pattern) => pattern.test(`/${file}`)).length !== 1)).toEqual([]);
	});
});

describe("staticFilesPatterns", () => {
	const patterns = staticFilesPatterns(FILES);
	const pattern = new RegExp(patterns[0] ?? "^$");

	test("fits a short list in one pattern", () => {
		expect(patterns).toHaveLength(1);
	});

	test.each(["/404.html", "/_astro/page.BJKMiHNA.js", "/favicon.svg", "/assets/images/og.jpg", "/blog", "/blog/", "/blog/index.html"])(
		"matches %s",
		(path) => expect(pattern.test(path)).toBe(true),
	);

	test.each(["/", "/about", "/api/hog/static/array.js", "/favicon.svgx", "/_astro/other.js", "/favicon-svg", "/assets/images/ogXjpg"])(
		"does not match %s",
		(path) => expect(pattern.test(path)).toBe(false),
	);

	test("a root index.html also matches /", () => {
		expect(new RegExp(staticFilesPatterns(["index.html"])[0] ?? "^$").test("/")).toBe(true);
	});

	test("keeps each pattern within the given length and a directory's index with its other paths", () => {
		const split = staticFilesPatterns(["a.js", "b.js", "blog/index.html", "c.js"], 30);
		expect(split).toEqual(["^/(?:a\\.js|b\\.js)$", "^/(?:blog/index\\.html|blog/?)$", "^/(?:c\\.js)$"]);
	});

	test("refuses a file whose own pattern is longer than the limit", () => {
		expect(() => staticFilesPatterns(["a-very-long-file-name.js"], 16)).toThrow(/a-very-long-file-name\.js/);
	});
});

describe("withContentTypes", () => {
	const files = [...FILES, ".well-known/security.txt"];

	test("sets the Content-Type of each listed file", () => {
		expect(withContentTypes(undefined, files, { "favicon.svg": "image/svg+xml" })).toEqual({
			"favicon.svg": { contentType: "image/svg+xml" },
		});
	});

	test("keeps the overrides already there and the other fields of the same file", () => {
		const existing: Record<string, VercelOverride> = { "blog/index.html": { path: "blog" }, "favicon.svg": { path: "icon" } };
		expect(withContentTypes(existing, files, { "favicon.svg": "image/svg+xml" })).toEqual({
			"blog/index.html": { path: "blog" },
			"favicon.svg": { path: "icon", contentType: "image/svg+xml" },
		});
		expect(existing).toEqual({ "blog/index.html": { path: "blog" }, "favicon.svg": { path: "icon" } });
	});

	test("refuses a file that is not among the static files", () => {
		expect(() => withContentTypes(undefined, FILES, STATIC_CONTENT_TYPES)).toThrow(/\.well-known\/security\.txt/);
	});
});

describe("STATIC_CONTENT_TYPES", () => {
	test("serves security.txt as UTF-8 text/plain, as RFC 9116 requires", () => {
		expect(STATIC_CONTENT_TYPES[".well-known/security.txt"]).toBe("text/plain; charset=utf-8");
	});

	test("names only files in public/", async () => {
		const root = new URL("../", import.meta.url);
		for (const file of Object.keys(STATIC_CONTENT_TYPES)) {
			expect({ file, exists: await Bun.file(new URL(`public/${file}`, root)).exists() }).toEqual({ file, exists: true });
		}
	});

	test("cannot be changed at runtime", () => {
		expect(Object.isFrozen(STATIC_CONTENT_TYPES)).toBe(true);
	});
});
