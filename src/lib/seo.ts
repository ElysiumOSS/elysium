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

/** The Organization logo in the JSON-LD. Google wants at least 112x112, so not the 32px favicon. */
export const ORGANIZATION_LOGO_PATH = "/assets/images/logo-512.png";

/**
 * The canonical URL for a page path: on the site's origin, with no trailing slash except for "/".
 *
 * Every page answers at both /about and /about/, so both must name the same canonical, and the
 * sitemap must list that same form. The path is set on the URL rather than resolved against it,
 * so "//about" stays a path on the site instead of becoming the host "about".
 */
export function canonicalUrl(pathname: string, site: string | URL): string {
	const path = pathname.replace(/\/{2,}/g, "/").replace(/\/+$/, "");
	const url = new URL(site);
	url.pathname = path.startsWith("/") ? path : `/${path}`;
	url.search = "";
	url.hash = "";
	return url.href;
}
