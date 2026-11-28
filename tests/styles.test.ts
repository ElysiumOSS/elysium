import { describe, expect, test } from "bun:test";

const root = new URL("../", import.meta.url);

describe("component styles", () => {
	// Astro has emitted a file's <style> blocks in different orders across versions, so when two
	// blocks set the same property, which one wins changed with an upgrade (the Support page did).
	test("each .astro file keeps its styles in at most one <style> block", async () => {
		const offenders: string[] = [];
		for await (const path of new Bun.Glob("src/**/*.astro").scan({ cwd: root.pathname })) {
			const text = await Bun.file(new URL(path, root)).text();
			const blocks = text.match(/^<style\b/gm)?.length ?? 0;
			if (blocks > 1) offenders.push(`${path} (${blocks})`);
		}
		expect(offenders).toEqual([]);
	});
});
