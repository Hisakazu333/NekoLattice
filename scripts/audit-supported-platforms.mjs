#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

import { normalizeSeverity, severityRank } from "./advisory-severity.mjs";
import { fetchCrateAdvisories, requestOsv } from "./osv-advisories.mjs";

export const DEFAULT_SUPPORTED_TARGETS = [
  "aarch64-apple-darwin",
  "x86_64-apple-darwin",
  "x86_64-pc-windows-msvc",
];

const DEFAULT_BLOCKING_SEVERITY = "MODERATE";

export function parseAuditTargets(value) {
  if (!value || !value.trim()) {
    return [...DEFAULT_SUPPORTED_TARGETS];
  }

  return value
    .split(",")
    .map((target) => target.trim())
    .filter(Boolean);
}

export function selectBlockingFindings(findings, threshold = DEFAULT_BLOCKING_SEVERITY) {
  const minimumRank = severityRank(threshold);
  return findings.filter((finding) => severityRank(finding.severity) >= minimumRank);
}

export function collectResolvedCrates(metadata) {
  if (!metadata?.resolve?.nodes || !Array.isArray(metadata.resolve.nodes)) {
    throw new Error("cargo metadata output is missing resolve.nodes");
  }

  const packagesById = new Map((metadata.packages ?? []).map((pkg) => [pkg.id, pkg]));
  const crates = [];
  const seen = new Set();

  for (const node of metadata.resolve.nodes) {
    const pkg = packagesById.get(node.id);
    if (!pkg?.source?.includes("crates.io")) {
      continue;
    }

    const key = `${pkg.name}@${pkg.version}`;
    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    crates.push({
      name: pkg.name,
      version: pkg.version,
      purl: `pkg:cargo/${pkg.name}@${pkg.version}`,
    });
  }

  return crates.sort((left, right) => {
    const byName = left.name.localeCompare(right.name);
    return byName === 0 ? left.version.localeCompare(right.version) : byName;
  });
}

export function collectNpmAuditFindings(auditJson) {
  const vulnerabilities = auditJson?.vulnerabilities ?? {};

  return Object.entries(vulnerabilities).flatMap(([name, vulnerability]) => {
    const via = Array.isArray(vulnerability.via) ? vulnerability.via : [];
    const advisories = via.filter((entry) => typeof entry === "object" && entry !== null);

    if (advisories.length === 0) {
      return [
        {
          ecosystem: "npm",
          packageName: name,
          packageVersion: vulnerability.range ?? "unknown",
          id: vulnerability.name ?? name,
          severity: normalizeSeverity(vulnerability.severity),
          summary: `${name} ${vulnerability.range ?? ""}`.trim(),
          target: "npm workspace",
        },
      ];
    }

    return advisories.map((advisory) => ({
      ecosystem: "npm",
      packageName: advisory.name ?? name,
      packageVersion: advisory.range ?? vulnerability.range ?? "unknown",
      id: advisory.url ?? advisory.source ?? advisory.name ?? name,
      severity: normalizeSeverity(advisory.severity ?? vulnerability.severity),
      summary: advisory.title ?? `${name} ${advisory.range ?? ""}`.trim(),
      target: "npm workspace",
    }));
  });
}

function cargoFinding(pkg, advisory, target) {
  const notes = [
    advisory.severitySource && `severity from ${advisory.severitySource}`,
    advisory.missingAliases?.length > 0 &&
      `no OSV record for alias ${advisory.missingAliases.join(", ")}`,
  ].filter(Boolean);

  return {
    ecosystem: "crates.io",
    packageName: pkg.name,
    packageVersion: pkg.version,
    id: advisory.ids.join(" / "),
    severity: advisory.severity,
    summary: [advisory.summary, ...notes.map((note) => `[${note}]`)].join(" ").trim(),
    target,
  };
}

// Crates shared by several targets are looked up once and reported for each target.
export async function collectCargoFindings(resolvedTargets, request = requestOsv) {
  const crates = [
    ...new Map(resolvedTargets.flatMap((entry) => entry.crates.map((pkg) => [pkg.purl, pkg]))).values(),
  ];
  const advisories = await fetchCrateAdvisories(crates, request);
  const advisoriesByPurl = new Map(crates.map((pkg, index) => [pkg.purl, advisories[index]]));

  return resolvedTargets.flatMap(({ target, crates: targetCrates }) =>
    targetCrates.flatMap((pkg) =>
      advisoriesByPurl.get(pkg.purl).map((advisory) => cargoFinding(pkg, advisory, target)),
    ),
  );
}

export function groupFindingsByIdentity(findings) {
  const groups = new Map();

  for (const finding of findings) {
    const key = [
      finding.ecosystem,
      finding.packageName,
      finding.packageVersion,
      finding.id,
      finding.severity,
      finding.summary,
    ].join("\0");
    const existing = groups.get(key);

    if (existing) {
      existing.targets.push(finding.target);
      continue;
    }

    groups.set(key, {
      ecosystem: finding.ecosystem,
      packageName: finding.packageName,
      packageVersion: finding.packageVersion,
      id: finding.id,
      severity: finding.severity,
      summary: finding.summary,
      targets: [finding.target],
    });
  }

  return [...groups.values()]
    .map((group) => ({
      ...group,
      targets: [...new Set(group.targets)].sort(),
    }))
    .sort((left, right) => {
      const bySeverity = severityRank(right.severity) - severityRank(left.severity);
      if (bySeverity !== 0) {
        return bySeverity;
      }

      const byPackage = `${left.ecosystem}:${left.packageName}`.localeCompare(
        `${right.ecosystem}:${right.packageName}`,
      );
      return byPackage === 0 ? left.id.localeCompare(right.id) : byPackage;
    });
}

function runCommand(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0 && !options.allowFailure) {
    const stderr = result.stderr?.trim();
    const stdout = result.stdout?.trim();
    const output = stderr || stdout || `exit status ${result.status}`;
    throw new Error(`${command} ${args.join(" ")} failed: ${output}`);
  }

  return result;
}

function parseJsonOutput(output, label) {
  try {
    return JSON.parse(output);
  } catch (error) {
    throw new Error(`Could not parse ${label} JSON: ${error.message}`);
  }
}

function resolveCargoTarget(target) {
  const metadataResult = runCommand("cargo", [
    "metadata",
    "--locked",
    "--filter-platform",
    target,
    "--format-version",
    "1",
  ]);
  const metadata = parseJsonOutput(metadataResult.stdout, `cargo metadata for ${target}`);
  return { target, crates: collectResolvedCrates(metadata) };
}

function auditNpm() {
  const result = runCommand("npm", ["audit", "--json"], { allowFailure: true });
  const stdout = result.stdout?.trim();
  if (!stdout) {
    if (result.status === 0) {
      return [];
    }
    throw new Error(result.stderr?.trim() || "npm audit failed without JSON output");
  }

  return collectNpmAuditFindings(parseJsonOutput(stdout, "npm audit"));
}

function printFindings(label, findings) {
  if (findings.length === 0) {
    console.log(`${label}: none`);
    return;
  }

  console.log(`${label}:`);
  for (const finding of groupFindingsByIdentity(findings)) {
    console.log(
      `- [${finding.severity}] ${finding.ecosystem} ${finding.packageName}@${finding.packageVersion} ` +
        `${finding.id} (${finding.targets.join(", ")}) ${finding.summary}`.trimEnd(),
    );
  }
}

async function main() {
  const targets = parseAuditTargets(process.env.NEKODROP_AUDIT_TARGETS);
  const threshold = normalizeSeverity(process.env.NEKODROP_AUDIT_THRESHOLD ?? DEFAULT_BLOCKING_SEVERITY);

  console.log("NekoLattice supported-platform security audit");
  console.log(`Rust targets: ${targets.join(", ")}`);
  console.log(`Blocking severity: ${threshold}`);

  const npmFindings = auditNpm();
  const resolvedTargets = targets.map(resolveCargoTarget);
  for (const { target, crates } of resolvedTargets) {
    console.log(`Cargo ${target}: ${crates.length} resolved crates`);
  }

  const allFindings = [...npmFindings, ...(await collectCargoFindings(resolvedTargets))];
  const blockingFindings = selectBlockingFindings(allFindings, threshold);
  const otherFindings = allFindings.filter((finding) => !blockingFindings.includes(finding));
  const isUnrated = (finding) => finding.severity === "UNKNOWN";

  printFindings("Blocking findings", blockingFindings);
  printFindings("Findings below the blocking severity", otherFindings.filter((finding) => !isUnrated(finding)));
  printFindings("Unrated findings (no published severity, not blocking)", otherFindings.filter(isUnrated));

  if (blockingFindings.length > 0) {
    const blockingCount = groupFindingsByIdentity(blockingFindings).length;
    throw new Error(`${blockingCount} blocking security finding(s) in supported dependency graph`);
  }

  console.log("No blocking vulnerabilities found in the supported dependency graph.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
