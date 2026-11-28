import { describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const CONFIGS = ["sentry.client.config.js", "sentry.server.config.js"];
// The header and query names that carry the visitor's address, from Sentry's v10-to-v11 migration guide.
const ADDRESS_TERMS = ["forwarded", "-ip", "remote-", "via", "-user"];

async function dataCollection() {
	const { SENTRY_DATA_COLLECTION } = await import("../src/lib/sentry-data-collection");
	return SENTRY_DATA_COLLECTION;
}

describe("Sentry data collection", () => {
	test("both Sentry configs pass the shared setting to Sentry.init", async () => {
		for (const name of CONFIGS) {
			const source = await Bun.file(new URL(name, root)).text();
			expect(source).toContain('import { SENTRY_DATA_COLLECTION } from "./src/lib/sentry-data-collection.ts";');
			expect(source).toMatch(/^\s*dataCollection:\s*SENTRY_DATA_COLLECTION,\s*$/m);
		}
	});

	test("collects no user fields (so no IP address), no cookies and no request or response bodies", async () => {
		const setting = await dataCollection();
		expect(setting.userInfo).toBe(false);
		expect(setting.cookies).toBe(false);
		expect(setting.httpBodies).toEqual([]);
	});

	test("filters the headers and query parameters that carry the visitor's address, and the Referer header", async () => {
		const setting = await dataCollection();
		expect(setting.httpHeaders).toEqual({
			request: { deny: [...ADDRESS_TERMS, "referer"] },
			response: { deny: ADDRESS_TERMS },
		});
		expect(setting.urlQueryParams).toEqual({ deny: ADDRESS_TERMS });
	});

	test("the installed SDK replaces the Referer value and keeps the other headers", async () => {
		const setting = await dataCollection();
		// The two functions Sentry filters request headers with: one for an event's request.headers (browser
		// events and replays, where HttpContext sends document.referrer as "Referer", and server error events),
		// one for the http.request.header.* attributes on server spans.
		const { _INTERNAL_filterKeyValueData, httpHeadersToSpanAttributes } = await import("@sentry/core");
		const referer = "https://example.org/search?q=private";
		expect(_INTERNAL_filterKeyValueData({ Referer: referer, "User-Agent": "agent" }, setting.httpHeaders.request)).toEqual({
			Referer: "[Filtered]",
			"User-Agent": "agent",
		});
		// Sentry.init resolves the setting before the filters read it; httpHeaders and cookies pass through unchanged.
		const resolved = setting as unknown as Parameters<typeof httpHeadersToSpanAttributes>[1];
		expect(httpHeadersToSpanAttributes({ referer, "user-agent": "agent" }, resolved)).toEqual({
			"http.request.header.referer": ["[Filtered]"],
			"http.request.header.user-agent": ["agent"],
		});
	});

	test("turns off the remaining categories, as Sentry's v10 default did", async () => {
		const setting = await dataCollection();
		expect(setting.genAI).toEqual({ inputs: false, outputs: false });
		expect(setting.databaseQueryData).toBe(false);
		expect(setting.queues).toBe(false);
		expect(setting.graphQL).toEqual({ document: false, variables: false });
	});

	test("the installed SDK reads dataCollection and no longer knows sendDefaultPii", async () => {
		const options = await Bun.file(new URL("node_modules/@sentry/core/build/types/types/options.d.ts", root)).text();
		expect(options).toContain("dataCollection?: DataCollection;");
		expect(options).not.toContain("sendDefaultPii");
	});

	test("no source file sets sendDefaultPii, which Sentry.init would silently ignore", async () => {
		const offenders: string[] = [];
		const scanned: string[] = [];
		for (const pattern of ["*.{js,mjs,cjs,ts}", "src/**/*.{js,mjs,cjs,ts,astro}"]) {
			for await (const file of new Bun.Glob(pattern).scan({ cwd: fileURLToPath(root) })) {
				scanned.push(file);
				const source = await Bun.file(new URL(file, root)).text();
				if (/sendDefaultPii\s*:/.test(source)) offenders.push(file);
			}
		}
		// Both Sentry configs must be among the files read, or the check proves nothing.
		expect(scanned).toEqual(expect.arrayContaining(CONFIGS));
		expect(offenders).toEqual([]);
	});
});
