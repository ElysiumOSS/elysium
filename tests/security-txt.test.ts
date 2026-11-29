import { describe, expect, test } from "bun:test";

// RFC 9116: https://www.rfc-editor.org/rfc/rfc9116
const root = new URL("../", import.meta.url);
const text = await Bun.file(new URL("public/.well-known/security.txt", root)).text();
const SITE = "https://elysium.tools";
const DAY = 24 * 60 * 60 * 1000;

const FIELD_NAMES = new Set([
	"acknowledgments",
	"canonical",
	"contact",
	"encryption",
	"expires",
	"hiring",
	"policy",
	"preferred-languages",
	"csaf",
]);

// RFC 9116 allows CRLF as well as LF (eol = *WSP [CR] LF), e.g. a checkout with core.autocrlf.
const fields = text
	.split(/\r?\n/)
	.filter((line) => line.trim() !== "" && !line.startsWith("#"))
	.map((line) => {
		const match = line.match(/^([A-Za-z-]+):[ \t]*(.*?)[ \t]*$/);
		return { name: match?.[1]?.toLowerCase() ?? `(not a field) ${line}`, value: match?.[2] ?? "" };
	});
const values = (name: string) => fields.filter((field) => field.name === name).map((field) => field.value);

describe("security.txt", () => {
	test("is plain ASCII text, every line (the last one too) ending in LF or CRLF", () => {
		expect(text).toMatch(/^(?:[\x20-\x7e]*\r?\n)+$/);
	});

	test("has only fields RFC 9116 defines", () => {
		expect(fields.map((field) => field.name).filter((name) => !FIELD_NAMES.has(name))).toEqual([]);
	});

	test("sends reports to the repository's private vulnerability reporting form, not an email address", () => {
		expect(values("contact")).toEqual(["https://github.com/ElysiumOSS/elysium/security/advisories/new"]);
		expect(text).not.toMatch(/mailto:|@/i);
	});

	test("has one Expires, an RFC 3339 time in UTC", () => {
		const expires = values("expires");
		expect(expires).toHaveLength(1);
		expect(expires[0]).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/);
		expect(Number.isNaN(Date.parse(expires[0] ?? ""))).toBe(false);
	});

	test("has not expired, and expires at most a year from now (renew it yearly)", () => {
		const expires = Date.parse(values("expires")[0] ?? "");
		expect(expires).toBeGreaterThan(Date.now());
		expect(expires - Date.now()).toBeLessThanOrEqual(366 * DAY);
	});

	test("names its own URL as canonical", () => {
		expect(values("canonical")).toEqual([new URL("/.well-known/security.txt", SITE).href]);
	});

	test("prefers reports in English", () => {
		expect(values("preferred-languages")).toEqual(["en"]);
	});
});
