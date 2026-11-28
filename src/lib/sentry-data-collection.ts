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

import type { BrowserOptions } from "@sentry/astro";

/** Header and query names that carry the visitor's address (X-Forwarded-For, X-Real-IP, X-Vercel-IP-City, Via...). */
const ADDRESS_TERMS = ["forwarded", "-ip", "remote-", "via", "-user"];

/**
 * What Sentry may collect about visitors. sentry.client.config.js and sentry.server.config.js both
 * pass it to Sentry.init as `dataCollection`.
 *
 * Sentry 11 removed `sendDefaultPii` (Sentry.init ignores it) and replaced it with `dataCollection`,
 * whose defaults collect more than v10 did with `sendDefaultPii` off: the visitor's IP address,
 * cookies, every request header, and request and response bodies. These are the values Sentry's
 * v10-to-v11 migration guide gives for keeping the v10 default, which was `sendDefaultPii` off, plus
 * the Referer request header.
 * https://docs.sentry.io/platforms/javascript/configuration/options/#dataCollection
 */
export const SENTRY_DATA_COLLECTION = {
	// No user.ip_address: the browser SDK tells Sentry not to infer it, and the server doesn't record it.
	userInfo: false,
	cookies: false,
	// Other headers and query parameters are still sent; Sentry always filters tokens, keys and the like.
	// "referer" replaces the Referer value with [Filtered]. It names the page or site the visitor came
	// from, which can be another site's URL; in the browser Sentry sends document.referrer under it.
	httpHeaders: {
		request: { deny: [...ADDRESS_TERMS, "referer"] },
		response: { deny: ADDRESS_TERMS },
	},
	httpBodies: [],
	urlQueryParams: { deny: ADDRESS_TERMS },
	genAI: { inputs: false, outputs: false },
	databaseQueryData: false,
	queues: false,
	graphQL: { document: false, variables: false },
} satisfies NonNullable<BrowserOptions["dataCollection"]>;
