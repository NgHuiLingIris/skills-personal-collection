---
name: crawl-training-websites
description: Crawl official training-provider websites and APIs and return structured lists of courses, certifications, learning paths, exams, or training offerings. Use when the user names a provider or domain such as "Red Hat", "Microsoft Learn", "AWS", "Coursera", or gives training catalog URLs and asks what trainings they provide, to crawl/scrape dynamic catalogs, compare provider catalogs, extract course metadata, update JSON/TS/CSV-ready training records, or verify catalog sources and crawl limits.
---

# Crawl Training Websites

## Workflow

Use this skill to turn a provider name or training website URL into a structured catalog of trainings.

1. Interpret the target:
   - If the user gives a provider name like `redhat`, identify the official training/catalog domain before crawling.
   - If the user gives URLs, crawl those URLs first unless the page clearly points to an official catalog API.
   - If the user asks for "all trainings", explain that catalogs may be paginated or filtered and crawl the official catalog plus reachable course/detail/API pages.
2. Prefer official structured sources before visible HTML:
   - Public catalog APIs, JSON endpoints, sitemap files, embedded Drupal/Next/React settings, structured data, then static HTML links.
   - For JavaScript-heavy catalogs, inspect page source for API endpoints before reaching for browser automation.
   - Use third-party pages only for discovery hints or when the user explicitly asks for broader market research.
3. Collect fields consistently:
   - `title`, `provider`, `type`, `code`, `url`, `summary`, `level`, `duration`, `delivery`, `cost`, `certification`, `topics`, `prerequisites`, `lastSeen`.
   - Keep unknown fields empty rather than guessing. Use `Not specified` only when adapting to a target schema that requires non-empty values.
4. Deduplicate by canonical URL first, then by provider plus normalized title/code.
5. If updating an existing data file:
   - Inspect the target schema/types before writing.
   - Preserve file encoding and unrelated content; avoid broad rewrites that change Unicode punctuation or add BOMs.
   - Remove prior records for the same provider only when doing a refresh and only by a provider-specific key.
   - Update derived metadata such as counts, source markers, and generation dates when present.
6. Validate outputs:
   - Count records by provider and source marker.
   - Run the target project’s parser/build when available, or a focused syntax check for the edited artifact.
   - Report unrelated validation failures separately from crawl/data problems.
7. Return a concise summary plus a structured table or JSON, depending on the user's request. Include source URLs, crawl date, filters used, crawl limits, blocked pages, and whether API/browser/static HTML was used.

## Quick Start

For normal HTML pages, use the bundled crawler:

```powershell
node C:\Users\Iris\.codex\skills\crawl-training-websites\scripts\crawl_training_catalog.mjs --provider redhat --out C:\tmp\redhat-trainings.json
```

For explicit URLs:

```powershell
node C:\Users\Iris\.codex\skills\crawl-training-websites\scripts\crawl_training_catalog.mjs --url https://www.redhat.com/en/services/training/all-courses-exams --out C:\tmp\trainings.json
```

The script is dependency-free and conservative. It now uses known official provider APIs when available, including Red Hat's public training search API, and falls back to static HTML crawling. For new dynamic catalogs, inspect the catalog page for endpoint settings such as `jsonapi`, `solrEndpoint`, `graphql`, `api`, `page`, `limit`, or `facet`.

## Provider Discovery

Read `references/provider-discovery.md` when the user gives only a provider name, asks for all offerings, the official catalog location is unclear, or the first crawl mostly returns navigation/footer links.

## Output Standards

- Group results by training type when useful: course, certification, exam, course with exam, learning path, subscription, workshop, webinar.
- Preserve provider course codes such as `RH124`, `EX200`, `DO180`, or `AI010` whenever present.
- Use the page's canonical URL if available; strip tracking parameters.
- Mention the crawl date in the answer because catalogs change.
- Avoid claiming completeness unless the crawl covered pagination, filters, sitemap/API data, and relevant detail pages.
- When the target schema differs from the skill schema, map fields explicitly and note important defaults, such as unknown cost/duration/level.