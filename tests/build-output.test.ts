import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";

// Checks what `bun run build` wrote. Skipped until a build exists; rebuild after changing the
// source, or these read the previous build.
const root = new URL("../", import.meta.url);
const STATIC_DIRS = ["dist/client", ".vercel/output/static"].filter((dir) => existsSync(new URL(dir, root)));

// The <script> types a browser runs (https://html.spec.whatwg.org/multipage/scripting.html#prepare-the-script-element).
// Any other type, such as application/ld+json, is a data block that CSP does not govern.
const JAVASCRIPT_TYPES = new Set([
	"",
	"module",
	"importmap",
	"speculationrules",
	"text/javascript",
	"application/javascript",
	"application/ecmascript",
	"application/x-ecmascript",
	"application/x-javascript",
	"text/ecmascript",
	"text/jscript",
	"text/livescript",
	"text/x-ecmascript",
	"text/x-javascript",
]);

function isExecutableType(attributes: string): boolean {
	const type = attributes.match(/\stype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
	const value = (type?.[1] ?? type?.[2] ?? type?.[3] ?? "").trim().toLowerCase();
	return JAVASCRIPT_TYPES.has(value) || /^text\/javascript1\.[0-5]$/.test(value);
}

/** Everything in the HTML that only runs with script-src 'unsafe-inline'. */
function inlineScripts(html: string): string[] {
	const found: string[] = [];
	for (const [, attributes = "", body = ""] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
		if (/\ssrc\s*=/i.test(attributes) || !isExecutableType(attributes)) continue;
		found.push(`<script${attributes}>${body.trim().slice(0, 80)}`);
	}
	for (const [handler] of html.matchAll(/<[a-z][^>]*?\son[a-z]+\s*=/gi)) found.push(handler.slice(-80));
	for (const [url] of html.matchAll(/\s(?:href|src|action)\s*=\s*["']?\s*javascript:/gi)) found.push(url);
	return found;
}

describe("inlineScripts", () => {
	test("finds inline classic and module scripts, event handlers and javascript: URLs", () => {
		const html = `<script>a()</script><script type="module">b()</script><button onclick="c()"></button><a href="javascript:d()">x</a>`;
		expect(inlineScripts(html)).toHaveLength(4);
	});

	test("ignores external scripts and JSON-LD", () => {
		const html = `<script src="/_astro/a.js"></script><script type="module" src="/_astro/b.js"></script><script type="application/ld+json">{"@type":"Organization"}</script>`;
		expect(inlineScripts(html)).toEqual([]);
	});
});

describe.skipIf(STATIC_DIRS.length === 0)("built pages", () => {
	test("have no inline script, event handler or javascript: URL the CSP would block", async () => {
		const offenders: string[] = [];
		for (const dir of STATIC_DIRS) {
			for await (const file of new Bun.Glob("**/*.html").scan({ cwd: new URL(dir, root).pathname })) {
				const html = await Bun.file(new URL(`${dir}/${file}`, root)).text();
				offenders.push(...inlineScripts(html).map((found) => `${dir}/${file}: ${found}`));
			}
		}
		expect(offenders).toEqual([]);
	});
});
