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
 * Represents a project.
 */
export interface Project {
	/**
	 * The unique identifier for the project.
	 */
	readonly id: string;
	/**
	 * The title of the project.
	 */
	readonly title: string;
	/**
	 * A brief description of the project.
	 */
	readonly description: string;
	/**
	 * A list of tags associated with the project.
	 */
	readonly tags: readonly string[];
	/**
	 * The URL to the project.
	 */
	readonly link: string;
	/**
	 * The URL of the project's image.
	 */
	readonly imageUrl?: string;
	/**
	 * The year the project was created.
	 */
	readonly year?: string;
	/**
	 * The logo/icon for the project.
	 */
	readonly logo?: string;
}
