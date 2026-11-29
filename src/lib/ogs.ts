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
 * Open Graph images for the project grid. The grid renders on the server, so it calls
 * {@link cachedOgImageFor} directly with each repo's GitHub URL; there is no public endpoint that
 * fetches caller-chosen URLs.
 */

import ogs from "open-graph-scraper";
import { memoizeAsyncByKey } from "@/lib/memo";

const userAgent =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/112.0.0.0 Safari/537.36";

/** Shown when a page has no usable og:image or can't be fetched. */
export const PLACEHOLDER_IMAGE = "https://placehold.co/1200x630";

/** Seconds to wait for a page before falling back to the placeholder. */
const FETCH_TIMEOUT_SECONDS = 5;

/** True for an absolute https URL. */
export function isHttpsUrl(value: string | undefined): value is string {
	if (!value) return false;
	try {
		return new URL(value).protocol === "https:";
	} catch {
		return false;
	}
}

/** The first https og:image in a scrape result, else the placeholder. */
export function pickOgImage(result: { ogImage?: { url?: string }[] }): string {
	const url = result.ogImage?.[0]?.url;
	return isHttpsUrl(url) ? url : PLACEHOLDER_IMAGE;
}

/** The og:image of an https page, else the placeholder. Never throws. */
export async function ogImageFor(link: string | undefined): Promise<string> {
	if (!isHttpsUrl(link)) return PLACEHOLDER_IMAGE;
	try {
		const { result } = await ogs({
			url: link,
			timeout: FETCH_TIMEOUT_SECONDS,
			fetchOptions: { headers: { "user-agent": userAgent } },
		});
		return pickOgImage(result);
	} catch (error) {
		console.error(`Failed to fetch the OG image for ${link}:`, error);
		return PLACEHOLDER_IMAGE;
	}
}

/** How {@link cachedOgImageFor} caches images in this function instance. */
export const OG_IMAGE_CACHE = Object.freeze({
	/** GitHub's og:image for a repo changes rarely, so an hour is plenty. */
	freshMs: 60 * 60 * 1000,
	/** While a page keeps failing, show its last image for up to a day instead of the placeholder. */
	staleMs: 24 * 60 * 60 * 1000,
	/** After a failure, fetch that page again at most once a minute. */
	retryMs: 60 * 1000,
	isGood: (image: string) => image !== PLACEHOLDER_IMAGE,
	/** The grid shows at most 100 repos (one page of GitHub's API). */
	maxKeys: 200,
});

const cachedImage = memoizeAsyncByKey(ogImageFor, OG_IMAGE_CACHE);

/**
 * {@link ogImageFor}, cached per page in this function instance (see {@link OG_IMAGE_CACHE}), so
 * renders that miss Vercel's page cache don't scrape every repo page again. Never throws.
 */
export function cachedOgImageFor(link: string | undefined): Promise<string> {
	return isHttpsUrl(link) ? cachedImage(link) : Promise.resolve(PLACEHOLDER_IMAGE);
}
