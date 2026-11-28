// @ts-check

import sitemap from "@astrojs/sitemap";
import vercel from "@astrojs/vercel";
import sentry from "@sentry/astro";
import tailwindcss from "@tailwindcss/vite";
import icon from "astro-icon";
import { defineConfig } from "astro/config";
import { canonicalUrl } from "./src/lib/seo.ts";

// https://astro.build/config
export default defineConfig({
	output: "server",

	adapter: vercel(),

	site: "https://elysium.tools",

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
