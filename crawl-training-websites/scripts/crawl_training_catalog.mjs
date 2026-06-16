#!/usr/bin/env node
import { writeFile } from "node:fs/promises";

const PROVIDER_HINTS = new Map([
  ["redhat", ["https://www.redhat.com/en/services/training/all-courses-exams"]],
  ["red hat", ["https://www.redhat.com/en/services/training/all-courses-exams"]],
  ["microsoft", ["https://learn.microsoft.com/en-us/training/"]],
  ["microsoft learn", ["https://learn.microsoft.com/en-us/training/"]],
  ["aws", ["https://aws.amazon.com/training/"]],
  ["google cloud", ["https://www.cloudskillsboost.google/"]],
  ["oracle", ["https://mylearn.oracle.com/"]],
]);

const GENERIC_LABELS = new Set([
  "browse offerings",
  "buy it",
  "choose your tier",
  "contact training",
  "explore training",
  "faqs",
  "find out more",
  "learn more",
  "skip to content",
  "talk to our learning team",
  "try it",
  "view all courses",
  "view course",
]);

const args = process.argv.slice(2);
const urls = [];
let provider = "";
let outPath = "";
let maxPages = 30;

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === "--provider") provider = args[++index] ?? "";
  else if (arg.startsWith("--provider=")) provider = arg.slice("--provider=".length);
  else if (arg === "--url") urls.push(args[++index] ?? "");
  else if (arg.startsWith("--url=")) urls.push(arg.slice("--url=".length));
  else if (arg === "--out") outPath = args[++index] ?? "";
  else if (arg.startsWith("--out=")) outPath = arg.slice("--out=".length);
  else if (arg === "--max-pages") maxPages = Number(args[++index] ?? maxPages);
  else if (/^https?:\/\//i.test(arg)) urls.push(arg);
}

const normalizedProvider = provider.trim();
const seeds = [...urls.filter(Boolean)];
if (normalizedProvider) {
  seeds.push(...(PROVIDER_HINTS.get(normalizedProvider.toLowerCase()) ?? []));
}

if (seeds.length === 0) {
  console.error("Usage: node crawl_training_catalog.mjs --provider redhat --out trainings.json");
  console.error("   or: node crawl_training_catalog.mjs --url https://example.com/training --out trainings.json");
  process.exit(1);
}

const apiResult = await fetchKnownProviderApi(normalizedProvider, seeds);
if (apiResult?.records?.length) {
  await writeResult({
    provider: normalizedProvider || apiResult.provider,
    crawledAt: new Date().toISOString(),
    seedUrls: unique(seeds),
    crawledUrls: apiResult.crawledUrls,
    records: dedupe(apiResult.records),
    sourceType: apiResult.sourceType,
    apiPagesFetched: apiResult.apiPagesFetched,
    errors: apiResult.errors,
  });
  process.exit(0);
}

const visited = new Set();
const queue = unique(seeds.map(cleanUrl));
const records = [];
const errors = [];

while (queue.length > 0 && visited.size < maxPages) {
  const url = queue.shift();
  if (!url || visited.has(url)) continue;
  visited.add(url);

  try {
    const html = await fetchText(url);
    const pageRecords = extractRecords(url, html, normalizedProvider);
    records.push(...pageRecords);

    for (const link of extractLinks(url, html)) {
      if (visited.size + queue.length >= maxPages) break;
      if (isTrainingLikeUrl(link, normalizedProvider) && sameHostOrKnownProvider(link, seeds)) {
        if (!visited.has(link) && !queue.includes(link)) queue.push(link);
      }
    }
  } catch (error) {
    errors.push({ url, error: error.message });
  }
}

const result = {
  provider: normalizedProvider || inferProviderFromUrl(seeds[0]),
  crawledAt: new Date().toISOString(),
  seedUrls: unique(seeds),
  crawledUrls: [...visited],
  records: dedupe(records),
  errors,
};

await writeResult(result);

async function fetchText(url) {
  const response = await fetch(url, {
    headers: {
      "user-agent": "Mozilla/5.0 training-catalog-crawler",
      accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8",
    },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return await response.text();
}

function extractRecords(url, html, providerName) {
  const title = clean(firstMatch(html, /<title[^>]*>([\s\S]*?)<\/title>/i));
  const description = clean(
    firstMatch(html, /<meta\s+[^>]*name=["']description["'][^>]*content=["']([^"']*)["'][^>]*>/i) ||
      firstMatch(html, /<meta\s+[^>]*content=["']([^"']*)["'][^>]*name=["']description["'][^>]*>/i),
  );
  const canonical = cleanUrl(firstMatch(html, /<link\s+[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["'][^>]*>/i) || url);
  const provider = providerName || inferProviderFromUrl(url);
  const code = firstCode(`${title} ${description} ${url}`);
  const type = inferType(`${title} ${description} ${url}`);
  const detailRecord = isTrainingLikeText(`${title} ${description} ${url}`)
    ? [{
        title,
        provider,
        type,
        code,
        url: canonical,
        summary: description,
        level: firstLabeledValue(html, ["level", "skill level"]),
        duration: firstLabeledValue(html, ["duration", "time"]),
        delivery: firstLabeledValue(html, ["delivery", "format"]),
        cost: firstLabeledValue(html, ["cost", "price"]),
        certification: type === "certification" || type === "exam" ? title : "",
        topics: [],
        prerequisites: firstLabeledValue(html, ["prerequisites", "prerequisite"]),
        lastSeen: new Date().toISOString().slice(0, 10),
      }]
    : [];

  const linkedRecords = extractLinks(url, html)
    .map((link) => {
      const label = isGenericLabel(link.label) ? titleFromUrl(link.href) : link.label;
      if (!label || !isTrainingLikeText(`${label} ${link.href}`)) return null;
      return {
        title: label,
        provider,
        type: inferType(`${label} ${link.href}`),
        code: firstCode(`${label} ${link.href}`),
        url: link.href,
        summary: "",
        level: "",
        duration: "",
        delivery: "",
        cost: "",
        certification: "",
        topics: [],
        prerequisites: "",
        lastSeen: new Date().toISOString().slice(0, 10),
      };
    })
    .filter(Boolean);

  return [...detailRecord, ...linkedRecords];
}

function extractLinks(baseUrl, html) {
  const links = [];
  const pattern = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = pattern.exec(html))) {
    const href = cleanUrl(absolutize(baseUrl, match[1]));
    const label = clean(match[2]);
    if (href && label && label.length <= 180) links.push({ href, label });
  }
  return dedupeLinks(links);
}

function firstLabeledValue(html, labels) {
  const text = clean(html);
  for (const label of labels) {
    const pattern = new RegExp(`${escapeRegex(label)}\\s*:?\\s*([^|\\n.]{2,80})`, "i");
    const match = text.match(pattern);
    if (match) return clean(match[1]);
  }
  return "";
}

function isTrainingLikeUrl(link, providerName) {
  const url = typeof link === "string" ? link : link.href;
  const text = `${url} ${typeof link === "string" ? "" : link.label} ${providerName}`.toLowerCase();
  if (/login|cart|checkout|privacy|terms|contact-us|contact|blog|press|support|docs|documentation|faq|verify/.test(text)) return false;
  return /training|course|certification|certified|exam|learn|learning|class|catalog|rh\d{3}|do\d{3}|ex\d{3}/.test(text);
}

function isTrainingLikeText(text) {
  return /training|course|certification|certified|exam|learning path|class|workshop|bootcamp|rh\d{3}|do\d{3}|ex\d{3}/i.test(text);
}

function inferType(text) {
  if (/exam|ex\d{3}/i.test(text)) return "exam";
  if (/certification|certified/i.test(text)) return "certification";
  if (/learning path|pathway/i.test(text)) return "learning path";
  if (/workshop|bootcamp/i.test(text)) return "workshop";
  return "course";
}

function firstCode(text) {
  return text.match(/\b[A-Z]{1,4}\d{2,4}\b/i)?.[0]?.toUpperCase() ?? "";
}

function sameHostOrKnownProvider(url, seeds) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return seeds.some((seed) => new URL(seed).hostname.replace(/^www\./, "") === host);
  } catch {
    return false;
  }
}

function dedupe(records) {
  const seen = new Set();
  const result = [];
  for (const record of records) {
    if (!record.title || !record.url) continue;
    const key = `${cleanUrl(record.url)}|${record.provider.toLowerCase()}|${record.title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(record);
  }
  return result.sort((a, b) => a.provider.localeCompare(b.provider) || a.title.localeCompare(b.title));
}

function dedupeLinks(links) {
  const seen = new Set();
  return links.filter((link) => {
    const key = `${link.href}|${link.label.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function firstMatch(value, pattern) {
  return value.match(pattern)?.[1] ?? "";
}

function clean(value = "") {
  return decodeEntities(String(value).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
}

function decodeEntities(value) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function absolutize(base, href) {
  try {
    return new URL(href, base).toString();
  } catch {
    return "";
  }
}

function cleanUrl(url) {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    for (const key of [...parsed.searchParams.keys()]) {
      if (/^utm_|^srsltid$|^gad_|^gbraid$|^gclid$|^hsa_/.test(key)) parsed.searchParams.delete(key);
    }
    return parsed.toString();
  } catch {
    return "";
  }
}

function inferProviderFromUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").split(".")[0];
  } catch {
    return "";
  }
}

function isGenericLabel(label) {
  return GENERIC_LABELS.has(label.toLowerCase());
}

function titleFromUrl(url) {
  try {
    const slug = new URL(url).pathname.split("/").filter(Boolean).pop() ?? "";
    if (!/\b[a-z]{1,4}\d{2,4}\b/i.test(slug) && !/course|exam|certif|training/i.test(slug)) return "";
    return slug
      .replace(/\.[a-z0-9]+$/i, "")
      .split("-")
      .filter(Boolean)
      .map((part) => (/^[a-z]{1,4}\d{2,4}$/i.test(part) ? part.toUpperCase() : part))
      .join(" ")
      .replace(/\b\w/g, (char) => char.toUpperCase());
  } catch {
    return "";
  }
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function writeResult(result) {
  const output = `${JSON.stringify(result, null, 2)}\n`;
  if (outPath) {
    await writeFile(outPath, output, "utf8");
    console.log(outPath);
  } else {
    process.stdout.write(output);
  }
}

async function fetchKnownProviderApi(providerName, seeds) {
  const providerKey = providerName.trim().toLowerCase();
  const looksLikeRedHat = providerKey === "redhat" || providerKey === "red hat" || seeds.some((seed) => /redhat\.com\/en\/services\/training\/all-courses-exams/i.test(seed));
  if (!looksLikeRedHat) return null;
  return await fetchRedHatTrainingApi(providerName || "Red Hat");
}

async function fetchRedHatTrainingApi(providerName) {
  const records = [];
  const crawledUrls = [];
  const errors = [];
  const maxApiPages = 50;
  let expectedTotal = null;

  for (let page = 0; page < maxApiPages; page += 1) {
    const apiUrl = `https://www.redhat.com/rhdc/jsonapi/solr_search/training?language=en&page=${page}`;
    crawledUrls.push(apiUrl);
    try {
      const payload = JSON.parse(await fetchText(apiUrl));
      const docs = payload?.body?.docs ?? [];
      expectedTotal = payload?.body?.numFound ?? expectedTotal;
      if (!Array.isArray(docs) || docs.length === 0) break;
      records.push(...docs.map((doc) => redHatDocToRecord(doc, providerName)));
      if (expectedTotal && records.length >= expectedTotal) break;
    } catch (error) {
      errors.push({ url: apiUrl, error: error.message });
      break;
    }
  }

  return {
    provider: providerName,
    sourceType: "official-api",
    apiPagesFetched: crawledUrls.length,
    crawledUrls,
    records,
    errors,
  };
}

function redHatDocToRecord(doc, providerName) {
  const taxonomy = Array.isArray(doc.taxonomy_training) ? doc.taxonomy_training : [];
  const title = cleanRedHatTitle(doc.title ?? "", doc.courseid ?? "");
  const type = taxonomy.includes("Course With Exam")
    ? "course with exam"
    : taxonomy.includes("Exam")
      ? "exam"
      : taxonomy.includes("Course")
        ? "course"
        : taxonomy.includes("Free")
          ? "course"
          : inferType(`${doc.title ?? ""} ${doc.url ?? ""}`);
  return {
    title,
    provider: providerName,
    type,
    code: String(doc.courseid ?? "").toUpperCase(),
    url: cleanUrl(doc.url ?? ""),
    summary: clean(doc.description ?? ""),
    level: "",
    duration: "",
    delivery: "",
    cost: taxonomy.includes("Free") ? "Free" : "",
    certification: type === "exam" || type === "course with exam" ? title : "",
    topics: [],
    prerequisites: "",
    lastSeen: new Date().toISOString().slice(0, 10),
    updated: doc.updated ?? "",
    sourceType: "official-api",
  };
}

function cleanRedHatTitle(rawTitle, code) {
  let title = clean(rawTitle).replace(/\s*\|\s*[A-Z]{1,5}\d{2,5}\s*$/i, "").trim();
  const normalizedCode = String(code || "").toUpperCase();
  if (normalizedCode && !new RegExp(`\\b${escapeRegex(normalizedCode)}\\b`).test(title)) {
    title = `${title} (${normalizedCode})`;
  }
  return title;
}