import { describe, expect, test } from "bun:test";

const root = new URL("../", import.meta.url);
const footer = await Bun.file(new URL("src/components/footer.astro", root)).text();

describe("footer License link", () => {
	test("points at a file this repo ships, on the master branch", async () => {
		const match = footer.match(/href="https:\/\/github\.com\/ElysiumOSS\/elysium\/blob\/master\/([^"]+)"/);
		expect(match?.[1]).toBe("LICENSE");
		expect(await Bun.file(new URL(match?.[1] ?? "", root)).exists()).toBe(true);
	});

	test("LICENSE is the Apache License 2.0 that every source header cites", async () => {
		const license = await Bun.file(new URL("LICENSE", root)).text();
		expect(license).toContain("Apache License");
		expect(license).toContain("Version 2.0, January 2004");
		expect(license).toContain("TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION");
		expect(license).toContain("END OF TERMS AND CONDITIONS");
	});
});
