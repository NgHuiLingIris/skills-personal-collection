# Provider Discovery

## Search Pattern

When given only a provider name, use current web search or browser search before crawling. Good queries:

- `<provider> training catalog`
- `<provider> courses certification training`
- `site:<official-domain> training certification course`
- `site:<official-domain> inurl:training course certification`
- `<provider> sitemap training courses`

Prefer official domains. If several official domains exist, pick the one that hosts the course catalog, not only marketing pages.

## Dynamic Catalog Pattern

If the static crawl returns mostly navigation links, inspect the catalog HTML and scripts for endpoint configuration before using browser automation. Search downloaded HTML/JS for:

- `jsonapi`, `solrEndpoint`, `graphql`, `api`, `search`, `facet`, `taxonomy`, `page`, `limit`, `offset`
- embedded settings objects such as `drupalSettings`, `__NEXT_DATA__`, or `window.__INITIAL_STATE__`
- pagination parameters used by the visible UI, commonly `page`, `start`, `offset`, `rows`, `limit`, or `page[limit]`

Query official APIs page by page until `numFound`, `total`, `next`, or an empty page indicates completion. Save raw API output to `C:\tmp` when normalizing into another project.

## Red Hat Example

For `redhat`, start with official Red Hat Training and Certification pages:

- Catalog page: `https://www.redhat.com/en/services/training/all-courses-exams`
- Public API endpoint: `https://www.redhat.com/rhdc/jsonapi/solr_search/training?language=en&page=0`

The API returns pages of training docs under `body.docs`, with `body.numFound` and `body.start`. Increment `page=0`, `page=1`, ... until all docs are fetched. Useful fields include:

- `title`, `url`, `description`, `courseid`, `taxonomy_training`, `updated`
- training types such as `Course`, `Exam`, `Course With Exam`, and `Free`

Expected Red Hat fields often include course codes (`RH124`, `RH134`, `RH294`, `DO180`, `EX200`, `AI010`), delivery formats, exams, certifications, products, and skill paths. Capture both courses and certification exams when the user asks for all trainings, but label exams as `exam` and course bundles as `course with exam`.

## Crawl Strategy

1. Find catalog or search pages.
2. Prefer public API/structured data when available.
3. Extract visible course cards and links if no structured source exists.
4. Follow course detail links when needed for duration, delivery, prerequisites, and certification mapping.
5. Check sitemap or structured data if catalog pages are sparse.
6. Stop crawling unrelated blog, support, event, legal, login, cart, verify, or documentation pages unless the user asks.

## Target File Updates

When asked to update an app data file:

- Read the target type/schema first.
- Normalize records in a temporary artifact before touching the target file.
- Preserve encoding. On Windows/PowerShell, avoid accidental BOMs and mojibake; prefer Node `fs.readFileSync/writeFileSync(..., 'utf8')` for generated TypeScript/JSON when practical.
- Check that arrays remain arrays after serialization; PowerShell `ConvertTo-Json` can serialize empty arrays unexpectedly in some object construction patterns.
- Run a focused count check such as provider count, ID prefix count, and source marker count.

## Quality Checks

- Confirm each row has a title and URL.
- Remove navigation/footer links that are not training offerings.
- Deduplicate pages with language, region, tracking, or campaign URL variants.
- Mark unavailable data as empty or `Not specified`; do not infer price or duration from another course.
- State any filters used, such as region, language, role, product, delivery type, API endpoint, and page count.