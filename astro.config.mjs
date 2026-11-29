// @ts-check

import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import sitemap from "@astrojs/sitemap";
import vercel from "@astrojs/vercel";
import sentry from "@sentry/astro";
import tailwindcss from "@tailwindcss/vite";
import icon from "astro-icon";
import { defineConfig } from "astro/config";
import { ISR_EXCLUDE, PAGE_CACHE_SECONDS } from "./src/lib/page-cache.ts";
import { SECURITY_HEADERS } from "./src/lib/security-headers.ts";
import { canonicalUrl } from "./src/lib/seo.ts";
import { STATIC_CONTENT_TYPES, withContentTypes, withStaticHeaders } from "./src/lib/vercel-static-headers.ts";

/**
 * Gives the files Vercel serves without the function (everything in .vercel/output/static, and the
 * 404.html sent for unmatched URLs) the headers the middleware sets on rendered responses, and sets
 * the Content-Type of the files in STATIC_CONTENT_TYPES. Astro runs the adapter's hooks first, so
 * .vercel/output/config.json exists by now; the adapter copies the client directory into
 * .vercel/output/static after every listed integration has run.
 * @returns {import("astro").AstroIntegration}
 */
function staticSecurityHeaders() {
	/** @type {URL} */
	let root;
	return {
		name: "elysium:static-security-headers",
		hooks: {
			"astro:config:done": ({ config }) => {
				root = config.root;
			},
			"astro:build:done": async ({ dir, logger }) => {
				const clientDir = fileURLToPath(dir);
				const files = (await readdir(clientDir, { recursive: true, withFileTypes: true }))
					.filter((entry) => entry.isFile())
					.map((entry) => relative(clientDir, join(entry.parentPath, entry.name)).split(sep).join("/"))
					.sort();
				const configFile = new URL("./.vercel/output/config.json", root);
				const vercelConfig = JSON.parse(await readFile(configFile, "utf8"));
				const routes = withStaticHeaders(vercelConfig.routes, files, SECURITY_HEADERS);
				const overrides = withContentTypes(vercelConfig.overrides, files, STATIC_CONTENT_TYPES);
				await writeFile(configFile, `${JSON.stringify({ ...vercelConfig, routes, overrides }, null, "\t")}\n`);
				logger.info(`Added security headers for ${files.length} static files and the 404 fallback`);
				logger.info(`Set the Content-Type of ${Object.keys(STATIC_CONTENT_TYPES).join(", ")}`);
			},
		},
	};
}

// https://astro.build/config
export default defineConfig({
	output: "server",

	// ISR keeps each rendered page for PAGE_CACHE_SECONDS and ignores query strings, so `/?x=<random>`
	// is served from the cache instead of rendering (and calling GitHub) again. The API routes are
	// excluded and always reach the function. See src/lib/page-cache.ts and
	// https://docs.astro.build/en/guides/integrations-guide/vercel/#isr
	adapter: vercel({
		isr: {
			expiration: PAGE_CACHE_SECONDS,
			exclude: [...ISR_EXCLUDE],
		},
	}),

	site: "https://elysium.tools",

	// The dev toolbar sets its config with an inline <script>, which script-src 'self' blocks in astro dev.
	devToolbar: { enabled: false },

	integrations: [
		sitemap({
			// List each page at its canonical URL (no trailing slash), as its <link rel="canonical"> does.
			serialize: (item) => ({ ...item, url: canonicalUrl(new URL(item.url).pathname, item.url) }),
		}),
		icon({
			// Embed only the icons the site uses; "*" put all 7,638 mdi icons in the server bundle.
			include: {
				mdi: ["github", "earth", "coffee", "coffee-outline"],
			},
		}),
		sentry({
			project: "elysium",
			org: "womb0comb0",
			authToken: process.env.SENTRY_AUTH_TOKEN,
			// sentry.client.config.js passes `release` to Sentry.init, so the integration need not
			// put it in every page as an inline <script> (which script-src 'self' would block).
			release: { inject: false },
		}),
		// Last, so it sees every file the other integrations write into the client output.
		staticSecurityHeaders(),
	],

	vite: {
		plugins: [tailwindcss()],
		build: {
			// Astro inlines small bundled scripts into the HTML; keep every script a file in /_astro/
			// so script-src needs no 'unsafe-inline' or hashes. Other assets keep Vite's 4 KiB default.
			assetsInlineLimit: (filePath) => (filePath.endsWith(".js") ? false : undefined),
		},
	},
});
