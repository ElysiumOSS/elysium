# GitHub Org Repos Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace hardcoded project data in `project-grid.astro` with live repo data fetched from the `ElysiumOSS` GitHub org at build time.

**Architecture:** A new utility `src/lib/github.ts` fetches and maps GitHub API data to the `Project` type. `project-grid.astro` imports the utility and drops its hardcoded array. All existing OG image enrichment and rendering logic is untouched.

**Tech Stack:** TypeScript, Astro (build-time `fetch`), GitHub REST API v3 (unauthenticated)

---

## Chunk 1: GitHub utility

### Task 1: Create `src/lib/github.ts`

**Files:**
- Create: `src/lib/github.ts`

- [ ] **Step 1: Create the file with the Apache license header and the `getElysiumRepos` function**

```typescript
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
  const response = await fetch(
    "https://api.github.com/orgs/ElysiumOSS/repos?per_page=100&type=public&sort=updated",
    { headers: { Accept: "application/vnd.github+json" } }
  );

  if (!response.ok) {
    console.error(`GitHub API error: ${response.status} ${response.statusText}`);
    return [];
  }

  const repos: GitHubRepo[] = await response.json();

  return repos
    .filter((repo) => !EXCLUDED_REPOS.has(repo.name))
    .map((repo) => ({
      id: repo.name,
      title: toTitleCase(repo.name),
      description: repo.description ?? "",
      tags: (repo.topics?.length ?? 0) > 0 ? repo.topics! : (repo.language ? [repo.language] : []),
      link: repo.html_url,
      year: new Date(repo.created_at).getFullYear().toString(),
    }));
}
```

- [ ] **Step 2: Commit**

```bash
git add src/lib/github.ts
git commit -m "feat: add GitHub org repo utility"
```

---

## Chunk 2: Wire up the component

### Task 2: Update `src/components/project-grid.astro`

**Files:**
- Modify: `src/components/project-grid.astro:18-81`

- [ ] **Step 1: Replace the hardcoded `projectsData` array with an import + call**

In the frontmatter, remove lines 18–81:
```typescript
import type { Project } from "@/core/types/project";

const projectsData: Omit<Project, "imageUrl">[] = [
  // ... all 6 hardcoded entries ...
];
```

Replace with:
```typescript
import { getElysiumRepos } from "@/lib/github";

const projectsData = await getElysiumRepos();
```

Everything below (the `Promise.all` OG image loop, the `<section>` markup, and the `<style>` block) stays completely unchanged.

- [ ] **Step 2: Build to verify no TypeScript errors and the component renders**

```bash
npm run build
```

Expected: build completes without errors. The project grid should now show ElysiumOSS repos.

- [ ] **Step 3: Commit**

```bash
git add src/components/project-grid.astro
git commit -m "feat: render ElysiumOSS GitHub repos in project grid"
```
