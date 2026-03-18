# GitHub Org Repos — Design Spec

**Date:** 2026-03-18
**Status:** Approved

## Problem

`project-grid.astro` displays hardcoded project data. The real source of truth is the [ElysiumOSS GitHub org](https://github.com/ElysiumOSS). The goal is to fetch and render live repo data at build time instead.

## Requirements

- Fetch all public repos from the `ElysiumOSS` GitHub org
- Exclude `package-template` and `.github`
- Unauthenticated GitHub API (no token)
- Build-time data fetching (Astro SSR/SSG frontmatter)

## Approach: Option B — Utility + Component Import

### New file: `src/lib/github.ts`

Exports a single function `getElysiumRepos()`:

1. Fetches `https://api.github.com/orgs/ElysiumOSS/repos?per_page=100&type=public&sort=updated`
   with header `Accept: application/vnd.github+json`
2. Filters out repos named `package-template` and `.github`
3. Maps each repo to `Omit<Project, "imageUrl">`:

| Project field | GitHub API field | Notes |
|---|---|---|
| `id` | `name` | raw repo name |
| `title` | `name` | hyphens → spaces, title-cased |
| `description` | `description` | fallback `""` |
| `tags` | `topics[]` | fallback to `[language]` if empty |
| `link` | `html_url` | |
| `year` | `created_at` | year portion only |

`logo` is omitted (optional field, not rendered by the component).

### Modified file: `src/components/project-grid.astro`

- Remove the hardcoded `projectsData` array
- Import and call `getElysiumRepos()` from `src/lib/github.ts`
- All existing OG image enrichment and rendering logic stays unchanged

## What Does Not Change

- `Project` type in `src/core/types/project.ts`
- OG image fetching logic
- Component rendering markup and styles
- No new env vars required
