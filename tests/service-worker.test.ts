import { describe, expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import { seoProps } from "../src/lib/seo";

const root = new URL("../", import.meta.url);
const workerSource = await Bun.file(new URL("public/service-worker.js", root)).text();

type Listener = (event: { waitUntil: (promise: Promise<unknown>) => void }) => void;

const OLD_CACHES = ["elysium-v1.0.1-static", "elysium-v1.0.1-dynamic", "elysium-v1.0.1-images"];
const OPEN_PAGES = ["https://elysium.tools/", "https://elysium.tools/about"];

/** Runs public/service-worker.js against a fake ServiceWorkerGlobalScope and records what it does. */
function loadWorker({ cacheNames = OLD_CACHES, controlledPages = OPEN_PAGES, cachesFail = false } = {}) {
	const calls: string[] = [];
	const listeners = new Map<string, Listener>();
	const matchAllOptions: unknown[] = [];
	const self = {
		addEventListener(type: string, listener: Listener) {
			listeners.set(type, listener);
		},
		skipWaiting: async () => {
			calls.push("skipWaiting");
		},
		caches: {
			keys: async () => {
				if (cachesFail) throw new Error("storage unavailable");
				return [...cacheNames];
			},
			delete: async (name: string) => {
				calls.push(`delete:${name}`);
				return true;
			},
		},
		registration: {
			unregister: async () => {
				calls.push("unregister");
				return true;
			},
		},
		clients: {
			matchAll: async (options?: unknown) => {
				matchAllOptions.push(options);
				return controlledPages.map((url) => ({
					url,
					navigate: async (to: string) => {
						calls.push(`navigate:${to}`);
						return null;
					},
				}));
			},
			claim: async () => {
				calls.push("claim");
			},
		},
	};
	runInNewContext(workerSource, { self, console: { ...console, warn() {} } });

	async function dispatch(type: string) {
		const pending: Promise<unknown>[] = [];
		listeners.get(type)?.({ waitUntil: (promise) => pending.push(promise) });
		await Promise.all(pending);
	}

	return { calls, listeners, matchAllOptions, dispatch };
}

describe("service worker kill switch", () => {
	test("has no fetch handler, so every request goes straight to the network", () => {
		const { listeners } = loadWorker();
		expect([...listeners.keys()].sort()).toEqual(["activate", "install"]);
	});

	test("takes over from the old worker straight away on install", async () => {
		const { calls, dispatch } = loadWorker();
		await dispatch("install");
		expect(calls).toEqual(["skipWaiting"]);
	});

	test("on activate deletes every cache, unregisters, then reloads the pages it controls", async () => {
		const { calls, matchAllOptions, dispatch } = loadWorker();
		await dispatch("activate");
		expect(calls).toEqual([
			"delete:elysium-v1.0.1-static",
			"delete:elysium-v1.0.1-dynamic",
			"delete:elysium-v1.0.1-images",
			"unregister",
			"navigate:https://elysium.tools/",
			"navigate:https://elysium.tools/about",
		]);
		// Controlled windows only (includeUncontrolled defaults to false).
		expect(matchAllOptions).toEqual([{ type: "window" }]);
	});

	test("never claims or reloads a page it does not control", async () => {
		const { calls, dispatch } = loadWorker({ controlledPages: [] });
		await dispatch("install");
		await dispatch("activate");
		expect(calls).toEqual(["skipWaiting", ...OLD_CACHES.map((name) => `delete:${name}`), "unregister"]);
	});

	test("still unregisters and reloads when clearing the caches fails", async () => {
		const { calls, dispatch } = loadWorker({ cachesFail: true });
		await dispatch("activate");
		expect(calls).toEqual(["unregister", ...OPEN_PAGES.map((url) => `navigate:${url}`)]);
	});
});

describe("service worker registration", () => {
	test("no page or script registers a service worker any more", async () => {
		const offenders: string[] = [];
		for (const pattern of ["src/**/*.{astro,ts,js,mjs}", "public/**/*.js"]) {
			for await (const path of new Bun.Glob(pattern).scan({ cwd: root.pathname })) {
				const text = await Bun.file(new URL(path, root)).text();
				if (text.includes("sw-register") || text.includes("serviceWorker.register")) offenders.push(path);
			}
		}
		expect(offenders).toEqual([]);
	});

	test("the web app manifest stays linked", async () => {
		const layout = await Bun.file(new URL("src/layouts/Layout.astro", root)).text();
		expect(layout).toContain("{...seoProps(");
		const page = { title: "Elysium", description: "Elysium.", pathname: "/", site: "https://elysium.tools" };
		expect(seoProps(page).extend?.link).toContainEqual({ rel: "manifest", href: "/manifest.json" });
		expect(await Bun.file(new URL("public/manifest.json", root)).exists()).toBe(true);
	});
});
