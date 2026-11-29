import { describe, expect, mock, test } from "bun:test";
import { type MemoOptions, memoizeAsync, memoizeAsyncByKey } from "../src/lib/memo";

/** A clock the test moves by hand. */
function fakeClock(start = 1_000_000) {
	let time = start;
	return {
		now: () => time,
		advance: (ms: number) => {
			time += ms;
		},
	};
}

const FRESH = 600_000;
const STALE = 86_400_000;
const RETRY = 60_000;

function options(now: () => number): MemoOptions<string> {
	return { freshMs: FRESH, staleMs: STALE, retryMs: RETRY, isGood: (value) => value !== "", now };
}

/** A loader that returns the queued values in order ("" means it failed). */
function loaderOf(...values: string[]) {
	const queue = [...values];
	return mock(async () => queue.shift() ?? "");
}

describe("memoizeAsync", () => {
	test("reuses a good value until it is no longer fresh", async () => {
		const clock = fakeClock();
		const load = loaderOf("v1", "v2");
		const get = memoizeAsync(load, options(clock.now));

		expect(await get()).toBe("v1");
		clock.advance(FRESH - 1);
		expect(await get()).toBe("v1");
		expect(load).toHaveBeenCalledTimes(1);

		clock.advance(1);
		expect(await get()).toBe("v2");
		expect(load).toHaveBeenCalledTimes(2);
	});

	test("shares one call between concurrent callers", async () => {
		const clock = fakeClock();
		let release: (value: string) => void = () => {};
		const load = mock(() => new Promise<string>((resolve) => (release = resolve)));
		const get = memoizeAsync(load, options(clock.now));

		const calls = [get(), get(), get()];
		release("v1");

		expect(await Promise.all(calls)).toEqual(["v1", "v1", "v1"]);
		expect(load).toHaveBeenCalledTimes(1);
	});

	test("serves the last good value while the loader fails, and retries at most once per retry period", async () => {
		const clock = fakeClock();
		const load = loaderOf("v1", "", "", "v2");
		const get = memoizeAsync(load, options(clock.now));

		expect(await get()).toBe("v1");
		clock.advance(FRESH);
		expect(await get()).toBe("v1"); // second call fails, last good value served
		expect(load).toHaveBeenCalledTimes(2);

		clock.advance(RETRY - 1);
		expect(await get()).toBe("v1"); // inside the retry period: no call
		expect(load).toHaveBeenCalledTimes(2);

		clock.advance(1);
		expect(await get()).toBe("v1"); // third call fails too
		expect(load).toHaveBeenCalledTimes(3);

		clock.advance(RETRY);
		expect(await get()).toBe("v2"); // recovers
		expect(load).toHaveBeenCalledTimes(4);
	});

	test("returns the failed value when there is no good one, without calling again inside the retry period", async () => {
		const clock = fakeClock();
		const load = loaderOf("", "", "v1");
		const get = memoizeAsync(load, options(clock.now));

		expect(await get()).toBe("");
		expect(await get()).toBe("");
		expect(load).toHaveBeenCalledTimes(1);

		clock.advance(RETRY);
		expect(await get()).toBe("");
		clock.advance(RETRY);
		expect(await get()).toBe("v1");
		expect(load).toHaveBeenCalledTimes(3);
	});

	test("stops serving a good value once it is older than the stale limit", async () => {
		const clock = fakeClock();
		const load = loaderOf("v1", "", "");
		const get = memoizeAsync(load, options(clock.now));

		expect(await get()).toBe("v1");
		clock.advance(STALE - 1);
		expect(await get()).toBe("v1");
		clock.advance(RETRY);
		expect(await get()).toBe("");
	});

	test("passes a rejection to the callers and caches nothing", async () => {
		const clock = fakeClock();
		let calls = 0;
		const load = mock(async () => {
			calls += 1;
			if (calls === 1) throw new Error("boom");
			return "v1";
		});
		const get = memoizeAsync(load, options(clock.now));

		await expect(get()).rejects.toThrow("boom");
		expect(await get()).toBe("v1");
		expect(load).toHaveBeenCalledTimes(2);
	});
});

describe("memoizeAsyncByKey", () => {
	test("caches each key separately", async () => {
		const clock = fakeClock();
		const load = mock(async (key: string) => `image of ${key}`);
		const get = memoizeAsyncByKey(load, { ...options(clock.now), maxKeys: 10 });

		expect(await get("a")).toBe("image of a");
		expect(await get("b")).toBe("image of b");
		expect(await get("a")).toBe("image of a");
		expect(load).toHaveBeenCalledTimes(2);
	});

	test("forgets every key when one more than the limit is added", async () => {
		const clock = fakeClock();
		const load = mock(async (key: string) => key);
		const get = memoizeAsyncByKey(load, { ...options(clock.now), maxKeys: 2 });

		await get("a");
		await get("b");
		await get("c"); // clears a and b
		await get("a");
		expect(load.mock.calls.map(([key]) => key)).toEqual(["a", "b", "c", "a"]);
	});
});
