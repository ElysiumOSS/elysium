import { describe, expect, test } from "bun:test";
import { isHttpsUrl, PLACEHOLDER_IMAGE, pickOgImage } from "../src/lib/ogs";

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
