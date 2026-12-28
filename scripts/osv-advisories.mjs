// Looks up crate advisories in OSV and completes them with severity and summary.

import { advisorySeverity, highestSeverity, isRated } from "./advisory-severity.mjs";

const OSV_API_URL = "https://api.osv.dev/v1/";
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_CONCURRENT_REQUESTS = 8;

export async function requestOsv(path, body) {
  let response;
  try {
    response = await fetch(new URL(path, OSV_API_URL), {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", "user-agent": "NekoLattice security audit" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.ok) {
      return await response.json();
    }
  } catch (error) {
    throw new Error(`OSV request ${path} failed: ${error.cause?.message ?? error.message}`);
  }

  const failure = new Error(`OSV request ${path} failed with HTTP ${response.status}`);
  failure.status = response.status;
  throw failure;
}

export function buildOsvQueryBatch(crates) {
  return {
    queries: crates.map((pkg) => ({
      package: {
        ecosystem: "crates.io",
        name: pkg.name,
      },
      version: pkg.version,
    })),
  };
}

async function mapWithConcurrency(items, worker) {
  const results = new Array(items.length);
  let next = 0;
  const runWorker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index]);
    }
  };

  const workerCount = Math.min(MAX_CONCURRENT_REQUESTS, items.length);
  await Promise.all(Array.from({ length: workerCount }, runWorker));
  return results;
}

async function queryAdvisoryIds(crates, request) {
  const idsByCrate = crates.map(() => []);
  let pending = buildOsvQueryBatch(crates).queries.map((query, index) => ({ index, query }));

  while (pending.length > 0) {
    const response = await request("querybatch", { queries: pending.map(({ query }) => query) });
    if (response?.results?.length !== pending.length) {
      throw new Error("OSV batch response does not match the number of queried crates");
    }

    const nextPages = [];
    response.results.forEach((result, position) => {
      const { index, query } = pending[position];
      idsByCrate[index].push(...(result.vulns ?? []).map((vulnerability) => vulnerability.id));
      if (result.next_page_token) {
        nextPages.push({ index, query: { ...query, page_token: result.next_page_token } });
      }
    });
    pending = nextPages;
  }

  return idsByCrate;
}

// Returns a Map from advisory id to its full record. OSV does not hold a record for every
// alias, so a 404 can be recorded as null; every other failure rejects.
async function fetchRecords(ids, request, { allowMissing = false } = {}) {
  const uniqueIds = [...new Set(ids)];
  const records = await mapWithConcurrency(uniqueIds, async (id) => {
    let record;
    try {
      record = await request(`vulns/${encodeURIComponent(id)}`);
    } catch (error) {
      if (allowMissing && error.status === 404) {
        return null;
      }
      throw error;
    }
    if (!record?.id) {
      throw new Error(`OSV returned an invalid record for ${id}`);
    }
    return record;
  });

  return new Map(uniqueIds.map((id, index) => [id, records[index]]));
}

// Records that name each other as aliases describe one vulnerability.
function mergeAliasedRecords(records) {
  let groups = [];

  for (const record of records) {
    const names = new Set([record.id, ...(record.aliases ?? [])]);
    const related = groups.filter((group) => [...names].some((name) => group.names.has(name)));
    groups = groups.filter((group) => !related.includes(group));
    groups.push({
      names: new Set([...names, ...related.flatMap((group) => [...group.names])]),
      records: [...related.flatMap((group) => group.records), record],
    });
  }

  return groups.map((group) => {
    const members = group.records.sort((left, right) => left.id.localeCompare(right.id));
    const ids = members.map((record) => record.id);
    return {
      ids,
      externalAliases: [...group.names].filter((name) => !ids.includes(name)).sort(),
      severity: highestSeverity(members.map(advisorySeverity)),
      summary: members.map((record) => record.summary).find(Boolean) ?? "",
    };
  });
}

function applyAliasSeverity(advisory, aliasRecords) {
  const candidates = advisory.externalAliases
    .map((alias) => aliasRecords.get(alias))
    .filter((record) => record && !record.withdrawn)
    .map((record) => ({ id: record.id, severity: advisorySeverity(record) }));
  const severity = highestSeverity([
    advisory.severity,
    ...candidates.map((candidate) => candidate.severity),
  ]);

  if (isRated(severity)) {
    const source = candidates.find((candidate) => candidate.severity === severity);
    return { ...advisory, severity, severitySource: source.id };
  }
  return {
    ...advisory,
    severity,
    missingAliases: advisory.externalAliases.filter((alias) => aliasRecords.get(alias) === null),
  };
}

// Returns one advisory list per crate, in the order of `crates`.
export async function fetchCrateAdvisories(crates, request = requestOsv) {
  const idsByCrate = await queryAdvisoryIds(crates, request);
  const records = await fetchRecords(idsByCrate.flat(), request);
  const advisoriesByCrate = idsByCrate.map((ids) =>
    mergeAliasedRecords([...new Set(ids)].map((id) => records.get(id))),
  );

  const isUnrated = (advisory) => !isRated(advisory.severity);
  const aliasRecords = await fetchRecords(
    advisoriesByCrate.flat().filter(isUnrated).flatMap((advisory) => advisory.externalAliases),
    request,
    { allowMissing: true },
  );

  return advisoriesByCrate.map((advisories) =>
    advisories.map((advisory) =>
      isUnrated(advisory) ? applyAliasSeverity(advisory, aliasRecords) : advisory,
    ),
  );
}
