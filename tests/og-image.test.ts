import { describe, expect, test } from "bun:test";
import { cachedOgImageFor, isHttpsUrl, OG_IMAGE_CACHE, PLACEHOLDER_IMAGE, pickOgImage } from "../src/lib/ogs";

describe("isHttpsUrl", () => {
	test("accepts only absolute https URLs", () => {
		expect(isHttpsUrl("https://github.com/ElysiumOSS/grepo")).toBe(true);
		for (const bad of [undefined, "", "http://github.com/x", "javascript:alert(1)", "/relative.png", "data:image/png;base64,AA"]) {
			expect(isHttpsUrl(bad)).toBe(false);
		}
	});
});

describe("pickOgImage", () => {
	test("uses the first https og:image", () => {
		expect(pickOgImage({ ogImage: [{ url: "https://opengraph.githubassets.com/1/ElysiumOSS/grepo" }] })).toBe(
			"https://opengraph.githubassets.com/1/ElysiumOSS/grepo",
		);
	});

	test("falls back to the placeholder for missing or unsafe images", () => {
		expect(pickOgImage({})).toBe(PLACEHOLDER_IMAGE);
		expect(pickOgImage({ ogImage: [] })).toBe(PLACEHOLDER_IMAGE);
		expect(pickOgImage({ ogImage: [{ url: "http://insecure.example/a.png" }] })).toBe(PLACEHOLDER_IMAGE);
		expect(pickOgImage({ ogImage: [{ url: "javascript:alert(1)" }] })).toBe(PLACEHOLDER_IMAGE);
	});
});

describe("cachedOgImageFor", () => {
	test("returns the placeholder for a link that is not https, without fetching it", async () => {
		for (const bad of [undefined, "", "http://github.com/x", "javascript:alert(1)"]) {
			expect(await cachedOgImageFor(bad)).toBe(PLACEHOLDER_IMAGE);
		}
	});

	test("treats the placeholder as a failure, so a page's last real image is kept and retried once a minute", () => {
		expect(OG_IMAGE_CACHE.isGood(PLACEHOLDER_IMAGE)).toBe(false);
		expect(OG_IMAGE_CACHE.isGood("https://opengraph.githubassets.com/1/ElysiumOSS/grepo")).toBe(true);
		expect(OG_IMAGE_CACHE.retryMs).toBe(60 * 1000);
		expect(OG_IMAGE_CACHE.maxKeys).toBeGreaterThanOrEqual(100);
	});
});
