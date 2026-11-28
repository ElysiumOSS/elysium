import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { getElysiumRepos, githubHeaders, toTitleCase } from "../src/lib/github";

describe("toTitleCase", () => {
	test("capitalises each word of a repo slug", () => {
		expect(toTitleCase("grepo")).toBe("Grepo");
		expect(toTitleCase("enterprise-recursive-web-scraper")).toBe("Enterprise Recursive Web Scraper");
	});

	test("keeps common acronyms upper-case", () => {
		expect(toTitleCase("ui-capture")).toBe("UI Capture");
		expect(toTitleCase("lead-osint")).toBe("Lead OSINT");
		expect(toTitleCase("enterprise-ai-recursive-web-scraper")).toBe("Enterprise AI Recursive Web Scraper");
		expect(toTitleCase("api-cli-oss-sdk-pr-js-ts-ml-llm")).toBe("API CLI OSS SDK PR JS TS ML LLM");
		expect(toTitleCase("Ui-Capture")).toBe("UI Capture");
	});

	test("only matches whole words", () => {
		expect(toTitleCase("guide-builder")).toBe("Guide Builder");
		expect(toTitleCase("prs-tools")).toBe("Prs Tools");
	});
});

describe("githubHeaders", () => {
	test("is unauthenticated without a token", () => {
		for (const token of [undefined, "", "   "]) {
			expect(githubHeaders(token)).toEqual({ Accept: "application/vnd.github+json" });
		}
	});

	test("sends a bearer token when one is set", () => {
		expect(githubHeaders(" ghp_example\n")).toEqual({
			Accept: "application/vnd.github+json",
			Authorization: "Bearer ghp_example",
		});
	});
});

describe("getElysiumRepos", () => {
	const realFetch = globalThis.fetch;
	const realToken = process.env.GITHUB_TOKEN;
	let errorSpy: ReturnType<typeof spyOn>;

	const repo = {
		name: "ui-capture",
		description: "Capture UI states",
		html_url: "https://github.com/ElysiumOSS/ui-capture",
		topics: ["playwright"],
		language: "TypeScript",
		created_at: "2025-03-01T00:00:00Z",
	};

	function stubFetch(impl: () => Promise<Response>) {
		const fn = mock(impl);
		globalThis.fetch = fn as unknown as typeof fetch;
		return fn;
	}

	beforeEach(() => {
		delete process.env.GITHUB_TOKEN;
		errorSpy = spyOn(console, "error").mockImplementation(() => {});
	});

	afterEach(() => {
		globalThis.fetch = realFetch;
		if (realToken === undefined) delete process.env.GITHUB_TOKEN;
		else process.env.GITHUB_TOKEN = realToken;
		errorSpy.mockRestore();
	});

	test("maps repos to projects and skips excluded ones", async () => {
		stubFetch(async () =>
			Response.json([repo, { ...repo, name: ".github" }, { ...repo, name: "lead-osint", topics: [], description: null }]),
		);

		expect(await getElysiumRepos()).toEqual([
			{
				id: "ui-capture",
				title: "UI Capture",
				description: "Capture UI states",
				tags: ["playwright"],
				link: "https://github.com/ElysiumOSS/ui-capture",
				year: "2025",
			},
			{
				id: "lead-osint",
				title: "Lead OSINT",
				description: "",
				tags: ["TypeScript"],
				link: "https://github.com/ElysiumOSS/ui-capture",
				year: "2025",
			},
		]);
	});

	test("returns an empty list and logs when GitHub rate-limits", async () => {
		stubFetch(async () => new Response("rate limited", { status: 403, statusText: "Forbidden" }));

		expect(await getElysiumRepos()).toEqual([]);
		expect(errorSpy).toHaveBeenCalled();
	});

	test("returns an empty list on a network error", async () => {
		stubFetch(async () => {
			throw new TypeError("fetch failed");
		});

		expect(await getElysiumRepos()).toEqual([]);
		expect(errorSpy).toHaveBeenCalled();
	});

	test("returns an empty list on an unexpected response shape", async () => {
		stubFetch(async () => Response.json({ message: "Not Found" }));
		expect(await getElysiumRepos()).toEqual([]);

		stubFetch(async () => new Response("<html>", { status: 200 }));
		expect(await getElysiumRepos()).toEqual([]);
	});

	test("skips malformed repo entries", async () => {
		stubFetch(async () => Response.json([null, { name: 42 }, repo]));

		expect((await getElysiumRepos()).map((project) => project.id)).toEqual(["ui-capture"]);
	});

	test("calls GitHub unauthenticated by default", async () => {
		const fetchMock = stubFetch(async () => Response.json([]));

		await getElysiumRepos();

		const init = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
		expect(init?.headers).toEqual({ Accept: "application/vnd.github+json" });
	});

	test("sends GITHUB_TOKEN when it is set", async () => {
		process.env.GITHUB_TOKEN = "ghp_example";
		const fetchMock = stubFetch(async () => Response.json([]));

		await getElysiumRepos();

		const init = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
		expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer ghp_example");
	});
});
