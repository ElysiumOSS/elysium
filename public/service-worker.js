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
 * Service worker kill switch.
 *
 * The site used to register a caching service worker at this URL. It forced a
 * reload about 3 s into every first visit, precached about 2.7 MB plus every
 * SSR page, served stale images and cached error responses. Nothing registers
 * a worker any more, but browsers that already have the old one keep running
 * it and re-check this URL on each navigation. This file replaces it: it takes
 * over at once, deletes every cache, unregisters itself and reloads the pages
 * it controls, so they come straight from the network.
 *
 * There is deliberately no fetch handler, so requests are never intercepted.
 * Keep this file at this URL until returning visitors have picked it up (a few
 * months after it shipped), then delete it.
 */

self.addEventListener("install", () => {
	self.skipWaiting();
});

self.addEventListener("activate", (event) => {
	event.waitUntil(retire());
});

async function deleteAllCaches() {
	const names = await self.caches.keys();
	await Promise.allSettled(names.map((name) => self.caches.delete(name)));
}

async function retire() {
	// Unregister even if the caches cannot be cleared, so this worker never outlives one run.
	await deleteAllCaches().catch((error) => console.warn("[Service Worker] Could not clear caches:", error));
	await self.registration.unregister();

	// Without includeUncontrolled this lists only the windows this worker controls, the only
	// ones navigate() may reload. A page it does not control is left alone.
	const windows = await self.clients.matchAll({ type: "window" });
	await Promise.allSettled(windows.map((client) => client.navigate(client.url)));
}
