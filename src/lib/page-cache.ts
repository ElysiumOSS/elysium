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
 * How long Vercel keeps the pages the function renders.
 *
 * astro.config.mjs turns on the Vercel adapter's `isr` option with these values (see
 * https://docs.astro.build/en/guides/integrations-guide/vercel/#isr). The adapter then writes a
 * prerender config whose `allowQuery` lists only its own routing parameters, so Vercel keeps one
 * copy per page whatever query string a visitor adds ("If an empty array, query values are not
 * considered for caching", https://vercel.com/docs/build-output-api/primitives#prerender-configuration-file).
 * Without it, every new query string (`/?x=1`, `/?x=2`, ...) missed the CDN and rendered the home
 * page again, calling GitHub each time.
 */

/** Seconds Vercel keeps a rendered page before rendering it again (the adapter's `isr.expiration`). */
export const PAGE_CACHE_SECONDS = 600;

/** Seconds the home page's fallback (GitHub failed, so no project list) is kept. */
export const FALLBACK_CACHE_SECONDS = 60;

/**
 * Routes Vercel never caches (the adapter's `isr.exclude`): the API routes. The PostHog proxy and
 * the Sentry tunnel take POSTs, and every API answer must come from the function.
 */
export const ISR_EXCLUDE: readonly RegExp[] = Object.freeze([/^\/api\/.+/]);

/**
 * The home page's Vercel-CDN-Cache-Control. Per the adapter docs, setting `isr.expiration` means
 * "Cache-Control directives set by your application are also respected", so the fallback is kept
 * for a minute rather than the full ten.
 */
export function homeCdnCacheControl(projectsLoaded: boolean): string {
	return projectsLoaded
		? `max-age=${PAGE_CACHE_SECONDS}, stale-while-revalidate=86400`
		: `max-age=${FALLBACK_CACHE_SECONDS}`;
}
