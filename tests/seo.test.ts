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

	test("marks a noindex page noindex and gives it no canonical link or og:url", () => {
		const props = seoProps({ ...page, pathname: "/404", noindex: true });
		expect(props.noindex).toBe(true);
		// astro-seo writes no canonical link only for null; undefined falls back to the request URL.
		expect(props.canonical).toBeNull();
		// astro-seo's og:url falls back to the request URL when unset, so a noindex page gets no Open Graph tags.
		expect(props.openGraph).toBeUndefined();
		expect(JSON.stringify(props)).not.toContain("/404");
	});

	test("keeps the title, description and Twitter card of a noindex page", () => {
		const props = seoProps({ ...page, pathname: "/404", noindex: true });
		expect(props.title).toBe(page.title);
		expect(props.description).toBe(page.description);
		expect(props.twitter?.image).toBe("https://elysium.tools/assets/images/og.jpg");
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
