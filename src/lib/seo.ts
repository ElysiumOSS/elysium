/**
 * Copyright 2025 Elysium OSS
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import type { SEOProps } from "astro-seo";

/** The Organization logo in the JSON-LD. Google wants at least 112x112, so not the 32px favicon. */
export const ORGANIZATION_LOGO_PATH = "/assets/images/logo-512.png";

/**
 * JSON for the body of a <script type="application/ld+json">, which set:html writes unescaped.
 *
 * JSON.stringify leaves "<" as it is, so a value containing "</script>" would end the element and
 * the rest would be parsed as HTML, and "<!--" changes how the HTML parser finds the end tag. Every
 * "<", ">" and "&" is written as a \u escape, and so are U+2028 and U+2029, which older JavaScript
 * parsers treat as line breaks. These characters only occur inside JSON strings, where the escapes
 * decode back to the same text, so the data is unchanged.
 */
export function serializeJsonLd(data: unknown): string {
	// JSON.stringify returns undefined for undefined, a function or a symbol, though its type says string.
	const json: string | undefined = JSON.stringify(data);
	if (json === undefined) throw new TypeError("JSON-LD data must be serializable as JSON.");
	return json.replace(/[<>&\u2028\u2029]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/**
 * The canonical URL for a page path: on the site's origin, with no trailing slash except for "/".
 *
 * Every page answers at both /about and /about/, so both must name the same canonical, and the
 * sitemap must list that same form. The path is set on the URL rather than resolved against it,
 * so "//about" stays a path on the site instead of becoming the host "about".
 */
export function canonicalUrl(pathname: string, site: string | URL): string {
	const path = pathname.replace(/\/{2,}/g, "/").replace(/\/+$/, "");
	const url = new URL(site);
	url.pathname = path.startsWith("/") ? path : `/${path}`;
	url.search = "";
	url.hash = "";
	return url.href;
}

/** Meta tags added to the ones astro-seo writes from its own props. */
const EXTRA_META = [
	{ name: "viewport", content: "width=device-width, initial-scale=1.0" },
	{ name: "theme-color", content: "#8B5CF6" },
	{ name: "mobile-web-app-capable", content: "yes" },
	{ name: "apple-mobile-web-app-capable", content: "yes" },
	{ name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
	{ name: "apple-mobile-web-app-title", content: "Elysium" },
	{ name: "application-name", content: "Elysium" },
	{ name: "msapplication-TileColor", content: "#8B5CF6" },
	{ name: "msapplication-config", content: "/browserconfig.xml" },
	{
		name: "keywords",
		content: "elysium, open source, development tools, framework, OSS, purple theme, modern development",
	},
	{ name: "author", content: "Elysium OSS" },
	// No robots tag here: astro-seo always writes one from its noindex and nofollow props.
	{ name: "language", content: "English" },
	{ name: "revisit-after", content: "7 days" },
];

const EXTRA_LINKS = [
	{ rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
	{ rel: "icon", type: "image/png", sizes: "192x192", href: "/assets/images/logo-192.png" },
	{ rel: "apple-touch-icon", sizes: "180x180", href: "/assets/images/logo-192.png" },
	{ rel: "manifest", href: "/manifest.json" },
];

export interface PageSeo {
	title: string;
	description: string;
	/** The request path, such as Astro.url.pathname. */
	pathname: string;
	site: string | URL;
	/** A path on the site; defaults to the shared social card. */
	image?: string;
	ogType?: string;
	/**
	 * Keeps the page out of search results, as the 404 page must be: robots "noindex", and no
	 * canonical link or og:url, which would name the page's own URL as one worth indexing.
	 */
	noindex?: boolean;
}

/** The props for astro-seo's <SEO> component on one page. */
export function seoProps({
	title,
	description,
	pathname,
	site,
	image = "/assets/images/og.jpg",
	ogType = "website",
	noindex = false,
}: PageSeo): SEOProps {
	const url = canonicalUrl(pathname, site);
	const imageUrl = new URL(image, site).toString();

	return {
		title,
		description,
		noindex,
		// astro-seo falls back to the request URL for an undefined canonical; only null drops the tag.
		canonical: noindex ? null : url,
		// Open Graph needs og:url, which astro-seo also fills with the request URL, so none at all here.
		openGraph: noindex
			? undefined
			: {
					basic: { title, type: ogType, image: imageUrl, url },
					optional: { description, siteName: "Elysium", locale: "en_US" },
					image: { url: imageUrl, alt: title },
				},
		twitter: {
			card: "summary_large_image",
			site: "@ElysiumOSS",
			creator: "@ElysiumOSS",
			title,
			description,
			image: imageUrl,
			imageAlt: title,
		},
		extend: { meta: EXTRA_META, link: EXTRA_LINKS },
	};
}
