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
 * Adds headers to the routes of .vercel/output/config.json for the responses Vercel serves without
 * the function: the files in .vercel/output/static and the prebuilt 404.html it sends for any
 * unmatched URL. Routes the function serves are left alone, because the middleware already sets the
 * headers there; the two sets of paths never overlap, so no response gets a header twice.
 *
 * https://vercel.com/docs/build-output-api/configuration#routes
 */

export type VercelRoute = Record<string, unknown> & {
	src?: string;
	dest?: string;
	status?: number;
	handle?: string;
	headers?: Record<string, string>;
	continue?: boolean;
};

/** Vercel's route schema allows at most 4096 characters in a route's `src` (@vercel/routing-utils). */
export const MAX_ROUTE_SRC_LENGTH = 4096;

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const toPattern = (alternatives: readonly string[]): string => `^/(?:${alternatives.join("|")})$`;

/** The URL paths of one static file: `x/index.html` is also served at `/x` and `/x/`, and `index.html` at `/`. */
function fileAlternatives(file: string): string[] {
	const index = file.match(/^(?:(.*)\/)?index\.html$/);
	if (!index) return [escapeRegex(file)];
	const dir = index[1];
	return dir === undefined ? [escapeRegex(file), ""] : [escapeRegex(file), `${escapeRegex(dir)}/?`];
}

/**
 * Regex sources matching the URL path of each static file, given as paths relative to the static
 * directory, split so that no source is longer than `maxLength`. Each file's paths stay in one
 * source, so a file matches exactly one of them. Only these exact paths match, so no path the
 * function serves does.
 */
export function staticFilesPatterns(files: readonly string[], maxLength = MAX_ROUTE_SRC_LENGTH): string[] {
	const groups = files.reduce<string[][]>((acc, file) => {
		const alternatives = fileAlternatives(file);
		if (toPattern(alternatives).length > maxLength) {
			throw new Error(`The path of ${file} is too long for a Vercel route; static headers not added.`);
		}
		const last = acc.at(-1);
		if (last && toPattern([...last, ...alternatives]).length <= maxLength) {
			return [...acc.slice(0, -1), [...last, ...alternatives]];
		}
		return [...acc, alternatives];
	}, []);
	return groups.map(toPattern);
}

/**
 * The routes with the headers added for static files and the 404 fallback; the input is not changed.
 * Throws if there are no files or either anchor route is missing, rather than writing a config that
 * leaves those responses without the headers.
 */
export function withStaticHeaders(
	routes: readonly VercelRoute[],
	files: readonly string[],
	headers: Readonly<Record<string, string>>,
): VercelRoute[] {
	// An empty list would give the pattern ^/(?:)$, which matches "/", a page the function renders.
	if (files.length === 0) throw new Error("No static files listed; static headers not added.");

	const filesystem = routes.findIndex((route) => route.handle === "filesystem");
	if (filesystem === -1) throw new Error("No filesystem handle in the Vercel routes; static headers not added.");

	const fallback = routes.findIndex((route) => route.dest === "/404.html" && route.status === 404);
	if (fallback === -1) throw new Error("No 404.html fallback in the Vercel routes; static headers not added.");

	const staticRoutes: VercelRoute[] = staticFilesPatterns(files).map((src) => ({ src, headers: { ...headers }, continue: true }));
	return routes.flatMap((route, index) => {
		if (index === fallback) return [{ ...route, headers: { ...route.headers, ...headers } }];
		if (index === filesystem) return [...staticRoutes, route];
		return [route];
	});
}
