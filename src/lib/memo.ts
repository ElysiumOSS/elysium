/**
 * Copyright 2025 Elysium OSS
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * In-process caching for the server's outbound calls (GitHub, Open Graph pages). It lives as long
 * as the function instance, so it only helps renders that reach a warm instance; the page cache in
 * front (see @/lib/page-cache) is what keeps most visits from rendering at all.
 */

export interface MemoOptions<T> {
	/** Milliseconds a good value is reused without calling the loader. */
	readonly freshMs: number;
	/** Milliseconds the last good value may still be served while the loader keeps failing. */
	readonly staleMs: number;
	/** Least milliseconds between two calls of a loader whose last call failed. */
	readonly retryMs: number;
	/** False for a value that means the load failed. */
	readonly isGood: (value: T) => boolean;
	/** The clock, in milliseconds. Tests pass a fake one. */
	readonly now?: () => number;
}

interface Stamped<T> {
	readonly value: T;
	readonly at: number;
}

/**
 * Wraps a loader that reports failure through its value (it never throws) so that:
 * - a good value is reused for `freshMs`;
 * - concurrent callers share one call;
 * - after a failure the loader is not called again for `retryMs`, and callers get the last good
 *   value if it is younger than `staleMs`, else the failed value.
 * A loader that rejects anyway passes the rejection to its callers, and nothing is cached.
 */
export function memoizeAsync<T>(load: () => Promise<T>, options: MemoOptions<T>): () => Promise<T> {
	const now = options.now ?? Date.now;
	let good: Stamped<T> | undefined;
	let failed: Stamped<T> | undefined;
	let inFlight: Promise<T> | undefined;

	const goodOr = (fallback: T): T => (good && now() - good.at < options.staleMs ? good.value : fallback);

	const settle = (value: T): T => {
		if (options.isGood(value)) {
			good = { value, at: now() };
			failed = undefined;
			return value;
		}
		failed = { value, at: now() };
		return goodOr(value);
	};

	return () => {
		const time = now();
		if (good && time - good.at < options.freshMs) return Promise.resolve(good.value);
		if (failed && time - failed.at < options.retryMs) return Promise.resolve(goodOr(failed.value));
		inFlight ??= load()
			.then(settle)
			.finally(() => {
				inFlight = undefined;
			});
		return inFlight;
	};
}

/**
 * {@link memoizeAsync} per key, for loaders that take an argument. Holds at most `maxKeys` keys;
 * adding one more forgets them all, which only costs a reload.
 */
export function memoizeAsyncByKey<T>(
	load: (key: string) => Promise<T>,
	options: MemoOptions<T> & { readonly maxKeys: number },
): (key: string) => Promise<T> {
	const memos = new Map<string, () => Promise<T>>();
	return (key) => {
		let memo = memos.get(key);
		if (!memo) {
			if (memos.size >= options.maxKeys) memos.clear();
			memo = memoizeAsync(() => load(key), options);
			memos.set(key, memo);
		}
		return memo();
	};
}
