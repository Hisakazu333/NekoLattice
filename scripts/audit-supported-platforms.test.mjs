import assert from "node:assert/strict";
import test from "node:test";

import { advisorySeverity, cvss3BaseScore } from "./advisory-severity.mjs";
import {
  collectCargoFindings,
  collectResolvedCrates,
  groupFindingsByIdentity,
  parseAuditTargets,
  selectBlockingFindings,
} from "./audit-supported-platforms.mjs";
import { buildOsvQueryBatch } from "./osv-advisories.mjs";

const COOKIE = { name: "cookie", version: "0.18.1", purl: "pkg:cargo/cookie@0.18.1" };
const COOKIE_VECTOR = "CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:H/A:N";
const COOKIE_GHSA = {
  id: "GHSA-8wcq-xq25-7fhm",
  aliases: ["CVE-2026-140014", "RUSTSEC-2026-0594"],
  summary: "cookie: Private cookie nonces can repeat in processes that fork",
  database_specific: { severity: "MODERATE" },
  severity: [{ type: "CVSS_V3", score: COOKIE_VECTOR }],
};
const COOKIE_RUSTSEC = {
  id: "RUSTSEC-2026-0594",
  aliases: ["CVE-2026-140014", "GHSA-8wcq-xq25-7fhm"],
  summary: "Private cookie nonces can repeat in processes that fork",
};

// Stands in for the OSV API: the batch endpoint returns ids only, as the real one does.
function fakeOsv({ vulnerable, records }) {
  const requests = [];
  const request = async (path, body) => {
    requests.push(path);
    if (path === "querybatch") {
      return {
        results: body.queries.map((query) => {
          const ids = vulnerable[query.package.name];
          return ids ? { vulns: ids.map((id) => ({ id, modified: "2026-12-01T00:00:00Z" })) } : {};
        }),
      };
    }

    const record = records[path.replace("vulns/", "")];
    if (record instanceof Error) {
      throw record;
    }
    if (!record) {
      throw httpError(path, 404);
    }
    return record;
  };
  return { request, requests };
}

function httpError(path, status) {
  return Object.assign(new Error(`OSV request ${path} failed with HTTP ${status}`), { status });
}

function cookieTargets(...targets) {
  return targets.map((target) => ({ target, crates: [COOKIE] }));
}

test("collectResolvedCrates only keeps crates present in the resolved target graph", () => {
  const metadata = {
    packages: [
      {
        id: "registry+https://github.com/rust-lang/crates.io-index#tauri@2.11.2",
        name: "tauri",
        version: "2.11.2",
        source: "registry+https://github.com/rust-lang/crates.io-index",
      },
      {
        id: "registry+https://github.com/rust-lang/crates.io-index#glib@0.18.5",
        name: "glib",
        version: "0.18.5",
        source: "registry+https://github.com/rust-lang/crates.io-index",
      },
      {
        id: "path+file:///repo/crates/nekolattice-core#0.1.0",
        name: "nekolattice-core",
        version: "0.1.0",
        source: null,
      },
    ],
    resolve: {
      nodes: [
        {
          id: "registry+https://github.com/rust-lang/crates.io-index#tauri@2.11.2",
        },
        {
          id: "path+file:///repo/crates/nekolattice-core#0.1.0",
        },
      ],
    },
  };

  assert.deepEqual(collectResolvedCrates(metadata), [
    {
      name: "tauri",
      version: "2.11.2",
      purl: "pkg:cargo/tauri@2.11.2",
    },
  ]);
});

test("parseAuditTargets accepts comma-separated target triples", () => {
  assert.deepEqual(parseAuditTargets("aarch64-apple-darwin, x86_64-pc-windows-msvc"), [
    "aarch64-apple-darwin",
    "x86_64-pc-windows-msvc",
  ]);
});

test("selectBlockingFindings blocks moderate or worse vulnerabilities", () => {
  const findings = [
    {
      packageName: "glib",
      packageVersion: "0.18.5",
      id: "GHSA-wrw7-89jp-8q8g",
      severity: "MODERATE",
      summary: "Unsound iterator",
      target: "x86_64-unknown-linux-gnu",
    },
    {
      packageName: "legacy",
      packageVersion: "1.0.0",
      id: "RUSTSEC-0000-0000",
      severity: "UNKNOWN",
      summary: "Unmaintained",
      target: "x86_64-pc-windows-msvc",
    },
  ];

  assert.deepEqual(selectBlockingFindings(findings).map((finding) => finding.id), [
    "GHSA-wrw7-89jp-8q8g",
  ]);
});

test("buildOsvQueryBatch uses ecosystem and name without purl", () => {
  assert.deepEqual(
    buildOsvQueryBatch([
      {
        name: "tauri",
        version: "2.11.2",
        purl: "pkg:cargo/tauri@2.11.2",
      },
    ]),
    {
      queries: [
        {
          package: {
            ecosystem: "crates.io",
            name: "tauri",
          },
          version: "2.11.2",
        },
      ],
    },
  );
});

test("groupFindingsByIdentity folds the same advisory across targets", () => {
  assert.deepEqual(
    groupFindingsByIdentity([
      {
        ecosystem: "crates.io",
        packageName: "unic-common",
        packageVersion: "0.9.0",
        id: "RUSTSEC-2025-0080",
        severity: "UNKNOWN",
        summary: "unmaintained",
        target: "x86_64-apple-darwin",
      },
      {
        ecosystem: "crates.io",
        packageName: "unic-common",
        packageVersion: "0.9.0",
        id: "RUSTSEC-2025-0080",
        severity: "UNKNOWN",
        summary: "unmaintained",
        target: "aarch64-apple-darwin",
      },
    ]),
    [
      {
        ecosystem: "crates.io",
        packageName: "unic-common",
        packageVersion: "0.9.0",
        id: "RUSTSEC-2025-0080",
        severity: "UNKNOWN",
        summary: "unmaintained",
        targets: ["aarch64-apple-darwin", "x86_64-apple-darwin"],
      },
    ],
  );
});

test("a MODERATE crate advisory blocks although the batch response only lists its id", async () => {
  const { request } = fakeOsv({
    vulnerable: { cookie: [COOKIE_GHSA.id] },
    records: { [COOKIE_GHSA.id]: COOKIE_GHSA },
  });

  const findings = await collectCargoFindings(cookieTargets("aarch64-apple-darwin"), request);

  assert.deepEqual(selectBlockingFindings(findings), [
    {
      ecosystem: "crates.io",
      packageName: "cookie",
      packageVersion: "0.18.1",
      id: COOKIE_GHSA.id,
      severity: "MODERATE",
      summary: COOKIE_GHSA.summary,
      target: "aarch64-apple-darwin",
    },
  ]);
});

test("GHSA and RUSTSEC records of one vulnerability become one finding per target", async () => {
  const { request, requests } = fakeOsv({
    vulnerable: { cookie: [COOKIE_RUSTSEC.id, COOKIE_GHSA.id] },
    records: { [COOKIE_GHSA.id]: COOKIE_GHSA, [COOKIE_RUSTSEC.id]: COOKIE_RUSTSEC },
  });

  const findings = await collectCargoFindings(
    cookieTargets("aarch64-apple-darwin", "x86_64-pc-windows-msvc"),
    request,
  );

  assert.deepEqual(
    findings.map(({ id, severity, target }) => ({ id, severity, target })),
    ["aarch64-apple-darwin", "x86_64-pc-windows-msvc"].map((target) => ({
      id: "GHSA-8wcq-xq25-7fhm / RUSTSEC-2026-0594",
      severity: "MODERATE",
      target,
    })),
  );
  assert.deepEqual(requests.toSorted(), [
    "querybatch",
    `vulns/${COOKIE_GHSA.id}`,
    `vulns/${COOKIE_RUSTSEC.id}`,
  ]);
});

test("a RUSTSEC record without severity takes it from an alias the batch did not return", async () => {
  const { request } = fakeOsv({
    vulnerable: { cookie: [COOKIE_RUSTSEC.id] },
    records: { [COOKIE_GHSA.id]: COOKIE_GHSA, [COOKIE_RUSTSEC.id]: COOKIE_RUSTSEC },
  });

  const [finding] = await collectCargoFindings(cookieTargets("aarch64-apple-darwin"), request);

  assert.equal(finding.id, COOKIE_RUSTSEC.id);
  assert.equal(finding.severity, "MODERATE");
  assert.match(finding.summary, /severity from GHSA-8wcq-xq25-7fhm/);
});

test("an advisory without any published severity is listed but does not block", async () => {
  const { request } = fakeOsv({
    vulnerable: { cookie: ["RUSTSEC-2026-0592"] },
    records: {
      "RUSTSEC-2026-0592": {
        id: "RUSTSEC-2026-0592",
        aliases: ["GHSA-hrj5-67jp-wqp9"],
        summary: "Stack overflow",
      },
    },
  });

  const findings = await collectCargoFindings(cookieTargets("aarch64-apple-darwin"), request);

  assert.deepEqual(
    findings.map(({ severity, summary }) => ({ severity, summary })),
    [
      {
        severity: "UNKNOWN",
        summary: "Stack overflow [no OSV record for alias GHSA-hrj5-67jp-wqp9]",
      },
    ],
  );
  assert.deepEqual(selectBlockingFindings(findings), []);
});

test("the audit fails when advisory details or aliases cannot be fetched", async () => {
  const detailPath = `vulns/${COOKIE_RUSTSEC.id}`;
  const cases = [
    { records: { [COOKIE_RUSTSEC.id]: httpError(detailPath, 503) }, expected: /HTTP 503/ },
    { records: {}, expected: /HTTP 404/ },
    { records: { [COOKIE_RUSTSEC.id]: {} }, expected: /invalid record/ },
    {
      records: {
        [COOKIE_RUSTSEC.id]: COOKIE_RUSTSEC,
        [COOKIE_GHSA.id]: httpError(`vulns/${COOKIE_GHSA.id}`, 500),
      },
      expected: /HTTP 500/,
    },
  ];

  for (const { records, expected } of cases) {
    const { request } = fakeOsv({ vulnerable: { cookie: [COOKIE_RUSTSEC.id] }, records });
    await assert.rejects(collectCargoFindings(cookieTargets("aarch64-apple-darwin"), request), expected);
  }
});

test("the audit fails on an incomplete batch response and follows result pages", async () => {
  await assert.rejects(
    collectCargoFindings(cookieTargets("aarch64-apple-darwin"), async () => ({})),
    /does not match the number of queried crates/,
  );

  const paged = async (path, body) => {
    if (path !== "querybatch") {
      return COOKIE_GHSA;
    }
    return body.queries[0].page_token
      ? { results: [{ vulns: [{ id: COOKIE_GHSA.id }] }] }
      : { results: [{ next_page_token: "page-2" }] };
  };
  const findings = await collectCargoFindings(cookieTargets("aarch64-apple-darwin"), paged);
  assert.deepEqual(findings.map((finding) => finding.id), [COOKIE_GHSA.id]);
});

test("cvss3BaseScore matches published CVSS 3.1 scores", () => {
  assert.equal(cvss3BaseScore(COOKIE_VECTOR), 6.5);
  assert.equal(cvss3BaseScore("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"), 9.8);
  assert.equal(cvss3BaseScore("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H"), 10);
  assert.equal(cvss3BaseScore("CVSS:3.0/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N"), 6.1);
  assert.equal(cvss3BaseScore("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N"), 0);
  assert.equal(cvss3BaseScore("CVSS:3.1/AV:N"), null);
});

test("advisorySeverity reads CVSS vectors and blocks on vectors it cannot score", () => {
  const withScores = (...scores) => ({ id: "RUSTSEC-0000-0000", severity: scores.map((score) => ({ score })) });
  const cvss4 = "CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N";

  assert.equal(advisorySeverity(withScores(COOKIE_VECTOR)), "MODERATE");
  assert.equal(advisorySeverity(withScores(cvss4, COOKIE_VECTOR)), "MODERATE");
  assert.equal(advisorySeverity(withScores()), "UNKNOWN");
  assert.equal(advisorySeverity(withScores(cvss4)), "UNSCORED");
  assert.equal(selectBlockingFindings([{ severity: "UNSCORED" }]).length, 1);
});
