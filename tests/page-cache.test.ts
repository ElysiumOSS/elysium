import { describe, expect, test } from "bun:test";
import { FALLBACK_CACHE_SECONDS, homeCdnCacheControl, ISR_EXCLUDE, PAGE_CACHE_SECONDS } from "../src/lib/page-cache";

const root = new URL("../", import.meta.url);

describe("ISR_EXCLUDE", () => {
	const excluded = (route: string) => ISR_EXCLUDE.some((pattern) => pattern.test(route));

	test("keeps every API route out of the page cache", () => {
		for (const route of ["/api/hog/[...path]", "/api/sentry-tunnel", "/api/health", "/api/version"]) {
			expect({ route, excluded: excluded(route) }).toEqual({ route, excluded: true });
		}
	});

	test("caches the pages", () => {
		for (const route of ["/", "/about", "/support", "/apiary"]) {
			expect({ route, excluded: excluded(route) }).toEqual({ route, excluded: false });
		}
	});
});

describe("homeCdnCacheControl", () => {
	test("keeps the page as long as ISR does, and serves it stale while it refreshes", () => {
		expect(homeCdnCacheControl(true)).toBe(`max-age=${PAGE_CACHE_SECONDS}, stale-while-revalidate=86400`);
	});

	test("keeps the fallback for a minute only", () => {
		expect(FALLBACK_CACHE_SECONDS).toBe(60);
		expect(homeCdnCacheControl(false)).toBe("max-age=60");
	});
});

describe("astro.config.mjs", () => {
	test("turns on the adapter's ISR with the shared expiration and exclusions", async () => {
		const config = await Bun.file(new URL("astro.config.mjs", root)).text();
		expect(config).toMatch(/adapter:\s*vercel\(\{\s*isr:\s*\{\s*expiration:\s*PAGE_CACHE_SECONDS,\s*exclude:\s*\[\.\.\.ISR_EXCLUDE\],?\s*\},?\s*\}\)/);
	});
});
