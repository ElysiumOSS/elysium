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

import type { Project } from "@/core/types/project";

const EXCLUDED_REPOS = new Set(["package-template", ".github"]);

interface GitHubRepo {
  name: string;
  description: string | null;
  html_url: string;
  topics?: string[];
  language: string | null;
  created_at: string;
}

function toTitleCase(slug: string): string {
  return slug
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export async function getElysiumRepos(): Promise<Omit<Project, "imageUrl" | "logo">[]> {
  try {
    const response = await fetch(
      "https://api.github.com/orgs/ElysiumOSS/repos?per_page=100&type=public&sort=updated",
      { headers: { Accept: "application/vnd.github+json" } }
    );

    if (!response.ok) {
      throw new Error(`GitHub API error: ${response.status} ${response.statusText}`);
    }

    const data: unknown = await response.json();
    if (!Array.isArray(data)) {
      console.error("GitHub API returned unexpected shape");
      return [];
    }
    const repos = data as GitHubRepo[];

    return repos
      .filter((repo) => !EXCLUDED_REPOS.has(repo.name))
      .map((repo) => ({
        id: repo.name,
        title: toTitleCase(repo.name),
        description: repo.description ?? "",
        tags: repo.topics?.length ? repo.topics : (repo.language ? [repo.language] : []),
        link: repo.html_url,
        year: new Date(repo.created_at).getFullYear().toString(),
      }));
  } catch (error) {
    throw new Error(`Failed to fetch ElysiumOSS repos: ${error instanceof Error ? error.message : String(error)}`);
  }
}
