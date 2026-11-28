import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import * as health from "../src/pages/api/health";
import * as version from "../src/pages/api/version";
import packageJson from "../package.json";

type Route = typeof health;
const context = {} as Parameters<Route["GET"]>[0];

const routes: [string, Route][] = [
	["/api/health", health],
	["/api/version", version],
];

describe.each(routes)("%s", (_, route) => {
	// Node (the Vercel runtime) throws on a 204 with a body and Bun does not, so assert the body is empty.
	test("answers OPTIONS with an empty 204 and the allowed methods", async () => {
		const response = await route.OPTIONS(context);
		expect(response.status).toBe(204);
		expect(response.headers.get("Allow")).toBe("GET, HEAD, OPTIONS");
		expect(response.body).toBeNull();
	});

	test("answers HEAD with an empty 200", async () => {
		const response = await route.HEAD(context);
		expect(response.status).toBe(200);
		expect(response.body).toBeNull();
	});

	test("answers GET with JSON", async () => {
		const response = await route.GET(context);
		expect(response.status).toBe(200);
		expect(response.headers.get("Content-Type")).toBe("application/json");
	});
});

describe("GET bodies", () => {
	test("/api/health reports ok", async () => {
		expect(await (await health.GET(context)).json()).toEqual({ message: "ok", status: 200 });
	});

	test("/api/version reports the package version", async () => {
		expect(await (await version.GET(context)).json()).toEqual({ version: packageJson.version, status: 200 });
	});
});

describe("/api/info", () => {
	test("is gone instead of serving template placeholders", () => {
		expect(existsSync(new URL("../src/pages/api/info.ts", import.meta.url))).toBe(false);
	});
});
