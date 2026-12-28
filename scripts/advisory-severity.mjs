// Severity names, ordering, and conversion of OSV severity data into those names.

const SEVERITY_RANK = {
  UNKNOWN: 0,
  LOW: 1,
  MODERATE: 2,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
  // The advisory has a CVSS vector that this script cannot score (CVSS 2 or 4,
  // or malformed). It ranks highest so the audit fails instead of ignoring it.
  UNSCORED: 5,
};

const CVSS3_WEIGHTS = {
  AV: { N: 0.85, A: 0.62, L: 0.55, P: 0.2 },
  AC: { L: 0.77, H: 0.44 },
  UI: { N: 0.85, R: 0.62 },
  C: { H: 0.56, L: 0.22, N: 0 },
  I: { H: 0.56, L: 0.22, N: 0 },
  A: { H: 0.56, L: 0.22, N: 0 },
};
const CVSS3_PRIVILEGES = {
  U: { N: 0.85, L: 0.62, H: 0.27 },
  C: { N: 0.85, L: 0.68, H: 0.5 },
};

export function normalizeSeverity(value) {
  if (!value || typeof value !== "string") {
    return "UNKNOWN";
  }

  const normalized = value.trim().toUpperCase();
  if (normalized === "MEDIUM") {
    return "MODERATE";
  }

  return SEVERITY_RANK[normalized] === undefined ? "UNKNOWN" : normalized;
}

export function severityRank(severity) {
  return SEVERITY_RANK[normalizeSeverity(severity)] ?? SEVERITY_RANK.UNKNOWN;
}

export function isRated(severity) {
  return severity !== "UNKNOWN" && severity !== "UNSCORED";
}

// A real rating wins over UNSCORED, and UNSCORED wins over UNKNOWN.
export function highestSeverity(severities) {
  const rated = severities.filter(isRated);
  return (rated.length > 0 ? rated : severities).reduce(
    (highest, severity) => (severityRank(severity) > severityRank(highest) ? severity : highest),
    "UNKNOWN",
  );
}

// CVSS 3.x base score: https://www.first.org/cvss/v3-1/specification-document
export function cvss3BaseScore(vector) {
  if (typeof vector !== "string" || !/^CVSS:3\.[01]\//.test(vector)) {
    return null;
  }

  const metrics = Object.fromEntries(vector.split("/").map((part) => part.split(":")));
  const weights = Object.entries(CVSS3_WEIGHTS).map(([metric, values]) => values[metrics[metric]]);
  const privileges = CVSS3_PRIVILEGES[metrics.S]?.[metrics.PR];
  if (privileges === undefined || weights.includes(undefined)) {
    return null;
  }

  const [attackVector, complexity, interaction, confidentiality, integrity, availability] = weights;
  const impactBase = 1 - (1 - confidentiality) * (1 - integrity) * (1 - availability);
  const scopeChanged = metrics.S === "C";
  const impact = scopeChanged
    ? 7.52 * (impactBase - 0.029) - 3.25 * (impactBase - 0.02) ** 15
    : 6.42 * impactBase;
  if (impact <= 0) {
    return 0;
  }

  const exploitability = 8.22 * attackVector * complexity * privileges * interaction;
  const score = Math.min((scopeChanged ? 1.08 : 1) * (impact + exploitability), 10);
  // Round up to one decimal, ignoring floating-point noise as the specification requires.
  return Math.ceil(Math.round(score * 100000) / 10000) / 10;
}

function severityFromScore(score) {
  const named = normalizeSeverity(score);
  if (named !== "UNKNOWN") {
    return named;
  }

  const baseScore = cvss3BaseScore(score);
  if (baseScore === null) {
    return "UNSCORED";
  }
  if (baseScore >= 9) {
    return "CRITICAL";
  }
  if (baseScore >= 7) {
    return "HIGH";
  }
  return baseScore >= 4 ? "MODERATE" : "LOW";
}

export function advisorySeverity(advisory) {
  const databaseSeverity = normalizeSeverity(advisory.database_specific?.severity);
  if (databaseSeverity !== "UNKNOWN") {
    return databaseSeverity;
  }

  const scores = [advisory, ...(advisory.affected ?? [])].flatMap((entry) => entry.severity ?? []);
  return highestSeverity(scores.map((entry) => severityFromScore(entry.score)));
}
