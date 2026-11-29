import { describe, expect, test } from "bun:test";
import { CONTENT_SECURITY_POLICY, SECURITY_HEADERS, STRICT_TRANSPORT_SECURITY } from "../src/lib/security-headers";

const root = new URL("../", import.meta.url);

function directive(name: string): string[] | undefined {
	const found = CONTENT_SECURITY_POLICY.split(";")
		.map((part) => part.trim().split(/\s+/))
		.find(([key]) => key === name);
	return found?.slice(1);
}

describe("Content-Security-Policy", () => {
	test("allows scripts only from this origin, with no 'unsafe-inline'", () => {
		expect(directive("script-src")).toEqual(["'self'"]);
	});

	test("sends analytics and error reports only to this origin", () => {
		expect(directive("connect-src")).toEqual(["'self'"]);
	});

	test("lets Sentry Replay start its blob: compression worker", () => {
		expect(directive("worker-src")).toEqual(["'self'", "blob:"]);
	});

	test("allows https and data: images but not plain http", () => {
		expect(directive("img-src")).toEqual(["'self'", "data:", "https:"]);
	});

	test("blocks plugins, <base> changes, foreign form targets and framing", () => {
		expect(directive("object-src")).toEqual(["'none'"]);
		expect(directive("base-uri")).toEqual(["'self'"]);
		expect(directive("form-action")).toEqual(["'self'"]);
		expect(directive("frame-ancestors")).toEqual(["'none'"]);
	});

	test("names no third-party host", () => {
		expect(CONTENT_SECURITY_POLICY).not.toMatch(/posthog|sentry|vercel|https?:\/\//);
	});
});

describe("Strict-Transport-Security", () => {
	const directives = STRICT_TRANSPORT_SECURITY.split(";").map((part) => part.trim().toLowerCase());

	test("keeps Vercel's two-year max-age", () => {
		expect(directives).toContain("max-age=63072000");
	});

	test("covers every subdomain", () => {
		expect(directives).toContain("includesubdomains");
	});

	test("does not ask for the preload lists, which take months to leave", () => {
		expect(directives).not.toContain("preload");
	});
});

describe("SECURITY_HEADERS", () => {
	test("carries HSTS, the policy and the four other headers", () => {
		expect(SECURITY_HEADERS).toEqual({
			"Strict-Transport-Security": STRICT_TRANSPORT_SECURITY,
			"Content-Security-Policy": CONTENT_SECURITY_POLICY,
			"X-Frame-Options": "DENY",
			"X-Content-Type-Options": "nosniff",
			"Referrer-Policy": "strict-origin-when-cross-origin",
			"Permissions-Policy": "geolocation=(), microphone=(), camera=()",
		});
	});

	test("cannot be changed at runtime", () => {
		expect(Object.isFrozen(SECURITY_HEADERS)).toBe(true);
	});

	test("is what the middleware sets", async () => {
		const middleware = await Bun.file(new URL("src/middleware.ts", root)).text();
		expect(middleware).toContain("SECURITY_HEADERS");
		expect(middleware).not.toContain("unsafe-inline");
	});
});

describe("pages", () => {
	test("have no inline script the CSP would block", async () => {
		const offenders: string[] = [];
		for await (const file of new Bun.Glob("src/**/*.astro").scan({ cwd: root.pathname })) {
			const source = await Bun.file(new URL(file, root)).text();
			for (const [tag] of source.matchAll(/<script\b[^>]*>/gi)) {
				if (!tag.includes("is:inline") && !tag.includes("set:html")) continue;
				if (/\ssrc\s*=/i.test(tag) || /\stype\s*=\s*["']?application\/ld\+json/i.test(tag)) continue;
				offenders.push(`${file}: ${tag}`);
			}
		}
		expect(offenders).toEqual([]);
	});
});

describe("astro dev", () => {
	test("runs without the dev toolbar, whose inline config script script-src 'self' blocks", async () => {
		const config = await Bun.file(new URL("astro.config.mjs", root)).text();
		expect(config).toMatch(/^\s*devToolbar:\s*\{\s*enabled:\s*false\s*\},?\s*$/m);
	});

	test("leaves out Vercel Analytics, which loads a debug script from va.vercel-scripts.com in development", async () => {
		const layout = await Bun.file(new URL("src/layouts/Layout.astro", root)).text();
		const uses = [...layout.matchAll(/^.*<Analytics\b.*$/gm)].map(([line]) => line.trim());
		expect(uses).toEqual(["{import.meta.env.PROD && <Analytics />}"]);
	});
});

describe("session recording", () => {
	test("PostHog leaves it to Sentry", async () => {
		const posthog = await Bun.file(new URL("src/scripts/posthog.js", root)).text();
		expect(posthog).toContain("disable_session_recording: true");
		expect(posthog).not.toMatch(/(?<!disable_)session_recording\s*:/);
	});

	test("Sentry keeps Replay in the browser", async () => {
		const sentry = await Bun.file(new URL("sentry.client.config.js", root)).text();
		expect(sentry).toContain("Sentry.replayIntegration()");
		expect(sentry).toMatch(/replaysOnErrorSampleRate:\s*1\.0/);
	});
});
