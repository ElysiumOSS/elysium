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
		}),
	],

	vite: {
		plugins: [tailwindcss()],
	},
});
