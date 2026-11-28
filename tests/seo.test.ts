import { describe, expect, test } from "bun:test";
import { canonicalUrl, ORGANIZATION_LOGO_PATH, seoProps } from "../src/lib/seo";

const SITE = "https://elysium.tools";
const root = new URL("../", import.meta.url);

describe("canonicalUrl", () => {
	test("keeps the root as a single slash", () => {
		expect(canonicalUrl("/", SITE)).toBe("https://elysium.tools/");
		expect(canonicalUrl("", SITE)).toBe("https://elysium.tools/");
	});

	test("gives /about and /about/ the same canonical, without the trailing slash", () => {
		expect(canonicalUrl("/about", SITE)).toBe("https://elysium.tools/about");
		expect(canonicalUrl("/about/", SITE)).toBe("https://elysium.tools/about");
		expect(canonicalUrl("/support//", SITE)).toBe("https://elysium.tools/support");
	});

	test("treats a leading double slash as a path, not as another host", () => {
		expect(canonicalUrl("//about", SITE)).toBe("https://elysium.tools/about");
		expect(canonicalUrl("//evil.example/x", SITE)).toBe("https://elysium.tools/evil.example/x");
	});

	test("uses only the site's origin and drops its path, query and hash", () => {
		expect(canonicalUrl("/support/", "https://elysium.tools/about/?ref=x#top")).toBe(
			"https://elysium.tools/support",
		);
		expect(canonicalUrl("/about", new URL(SITE))).toBe("https://elysium.tools/about");
	});

	test("keeps percent-encoding as it is", () => {
		expect(canonicalUrl("/caf%C3%A9/", SITE)).toBe("https://elysium.tools/caf%C3%A9");
	});
});

describe("seoProps", () => {
	const page = {
		title: "Elysium - About",
		description: "Learn about Elysium.",
		pathname: "/about/",
		site: SITE,
	};

	test("names the canonical URL as the canonical link and og:url of an indexable page", () => {
		const props = seoProps(page);
		expect(props.noindex).toBeFalsy();
		expect(props.canonical).toBe("https://elysium.tools/about");
		expect(props.openGraph?.basic.url).toBe("https://elysium.tools/about");
		expect(props.openGraph?.basic.image).toBe("https://elysium.tools/assets/images/og.jpg");
	});

	test("adds no robots meta of its own, since astro-seo always writes one from noindex", () => {
		const names = (seoProps(page).extend?.meta ?? []).map((meta) => meta.name?.toLowerCase());
		expect(names).not.toContain("robots");
		expect(names).toContain("viewport");
	});
});

describe("ORGANIZATION_LOGO_PATH", () => {
	test("is a PNG in public/ at least 112x112, Google's minimum for an Organization logo", async () => {
		const file = Bun.file(new URL(`public${ORGANIZATION_LOGO_PATH}`, root));
		expect(await file.exists()).toBe(true);
		const header = new DataView(await file.slice(0, 24).arrayBuffer());
		expect(header.getUint32(0)).toBe(0x89504e47); // "\x89PNG"
		expect(header.getUint32(16)).toBeGreaterThanOrEqual(112); // IHDR width
		expect(header.getUint32(20)).toBeGreaterThanOrEqual(112); // IHDR height
	});
});
