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

const REPOS_URL = "https://api.github.com/orgs/ElysiumOSS/repos?per_page=100&type=public&sort=updated";

/** Milliseconds to wait for GitHub before rendering without the project list. */
const FETCH_TIMEOUT_MS = 5000;

/** Slug words shown upper-case in titles ("ui-capture" -> "UI Capture"). */
const ACRONYMS = new Set(["ui", "ai", "osint", "api", "cli", "oss", "sdk", "pr", "js", "ts", "ml", "llm"]);

interface GitHubRepo {
  name: string;
  description: string | null;
  html_url: string;
  topics?: string[];
  language: string | null;
  created_at: string;
}

export function toTitleCase(slug: string): string {
  return slug
    .split("-")
    .map((word) => (ACRONYMS.has(word.toLowerCase()) ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(" ");
}

/**
 * Headers for the GitHub API. Calls are unauthenticated (60 an hour per IP) unless a token is
 * given, which raises the limit to 5,000 an hour.
 */
export function githubHeaders(token: string | undefined): Record<string, string> {
  const trimmed = token?.trim();
  return {
    Accept: "application/vnd.github+json",
    ...(trimmed ? { Authorization: `Bearer ${trimmed}` } : {}),
  };
}

function isRepo(value: unknown): value is GitHubRepo {
  if (typeof value !== "object" || value === null) return false;
  const repo = value as Record<string, unknown>;
  return typeof repo.name === "string" && typeof repo.html_url === "string";
}

/**
 * The ElysiumOSS public repos as projects. Never throws: on a GitHub error, rate limit, timeout or
 * unexpected response it logs and returns an empty list, so the home page still renders.
 */
export async function getElysiumRepos(): Promise<Omit<Project, "imageUrl">[]> {
  try {
    // Read at request time; import.meta.env would inline the token into the server bundle at build.
    const response = await fetch(REPOS_URL, {
      headers: githubHeaders(process.env.GITHUB_TOKEN),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (!response.ok) {
      console.error(`Failed to fetch ElysiumOSS repos: GitHub API error ${response.status} ${response.statusText}`);
      return [];
    }

    const data: unknown = await response.json();
    if (!Array.isArray(data)) {
      console.error("Failed to fetch ElysiumOSS repos: GitHub API returned an unexpected response shape");
      return [];
    }

    return data
      .filter(isRepo)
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
    console.error("Failed to fetch ElysiumOSS repos:", error);
    return [];
  }
}
