import type { ReceivedBundleDto, ReceiveReportDto } from "./types";
import { sourceText, type Translate } from "./i18n/index.ts";
import { formatBytes } from "./transferProgress.ts";

export type BundleImportStatusTone = "ready" | "pending" | "success" | "warning" | "danger" | "muted";
export type BundleImportNextAction =
  | "import"
  | "choose_conflict_strategy"
  | "retry_import"
  | "request_rollback"
  | "inspect_rollback_block"
  | "none"
  | "wait_for_adapter";

export interface BundleImportStatusView {
  label: string;
  detail: string;
  tone: BundleImportStatusTone;
  nextAction: BundleImportNextAction;
}

export function receiveBundleSummaryLine(report: ReceiveReportDto) {
  const bundle = report.bundle;
  if (!bundle) return null;
  return `${bundle.display_name} · ${bundleTypeLabel(bundle.bundle_type)} · ${bundle.source_app} · ${formatBytes(bundle.total_bytes)}`;
}

export function receiveBundleStatusLabel(report: ReceiveReportDto) {
  const bundle = report.bundle;
  if (!bundle) return null;
  return bundleStatusLabel(bundle);
}

export function bundleStatusLabel(bundle: ReceivedBundleDto) {
  if (bundle.staging_status === "imported") {
    return nothingImported(bundle) ? "本次没有写入文件" : "已导入";
  }
  if (bundle.staging_status === "rolled_back") return "已撤回";
  if (bundle.staging_status === "deleted") return "已删除";
  if (bundle.staging_status === "import_failed") return "导入失败";
  if (bundle.staging_status === "expired") return "已过期";
  if (bundle.import_conflict || bundle.import_blocking_reason === "destination_exists") return "已存在";
  if (bundle.can_import_now) return "可导入";
  return bundle.import_allowed ? "等待导入" : "仅保存";
}

function nothingImported(bundle: ReceivedBundleDto) {
  return bundle.rollback_blocking_reason === "no_imported_files"
    || (bundle.file_count > 0 && bundle.import_skipped_file_count === bundle.file_count);
}

/** Keep the toast and the settings row consistent even if another app created the last file. */
export function bundleImportSummary(bundle: ReceivedBundleDto, t: Translate, showName = false) {
  const skipped = bundle.import_skipped_file_count;
  const strategy = bundle.imported_with_strategy;
  const title = nothingImported(bundle)
    ? [showName ? bundle.display_name : "", t("本次没有写入文件")].filter(Boolean).join(" · ")
    : showName ? t("已导入：{name}", { name: bundle.display_name }) : t("已导入");
  return [
    title,
    skipped > 0 ? t("跳过 {n} 个冲突", { n: skipped }) : "",
    strategy && !(strategy === "skip_conflicts" && skipped > 0) ? t(bundleImportStrategyLabel(strategy)) : ""
  ].filter(Boolean).join(" · ");
}

export function receiveBundleImportHint(bundle: ReceivedBundleDto) {
  return bundleImportStatusView(bundle).detail;
}

/** detail 里带数字的句子要按界面语言拼，所以从外面传 t；不传就是简体原文 */
export function bundleImportStatusView(bundle: ReceivedBundleDto, t: Translate = sourceText): BundleImportStatusView {
  const label = bundleStatusLabel(bundle);
  if (bundle.staging_status === "imported") {
    const detail = bundleImportSummary(bundle, t);
    if (nothingImported(bundle)) {
      return { label, detail, tone: "muted", nextAction: "none" };
    }
    const receipt = bundle.has_import_receipt
      ? bundle.can_request_rollback
        ? ` · ${t("可撤回 {n} 个", { n: bundle.rollback_file_count })}`
        : ` · ${t(bundleRollbackBlockingLabel(bundle.rollback_blocking_reason))}`
      : "";
    return {
      label,
      detail: `${detail}${receipt}`,
      tone: "success",
      nextAction: bundle.can_request_rollback ? "request_rollback" : "none"
    };
  }
  if (bundle.staging_status === "rolled_back") {
    return {
      label,
      detail: bundle.rolled_back_file_count > 0
        ? t("已撤回 {n} 个导入文件", { n: bundle.rolled_back_file_count })
        : "导入已撤回或不可再次撤回",
      tone: "muted",
      nextAction: "none"
    };
  }
  if (bundle.staging_status === "deleted") {
    return {
      label,
      detail: "暂存已删除，历史记录保留",
      tone: "muted",
      nextAction: "none"
    };
  }
  if (bundle.staging_status === "import_failed") {
    return {
      label,
      detail: "导入没有完成，暂存仍可重试",
      tone: "warning",
      nextAction: bundle.can_import_now ? "retry_import" : "choose_conflict_strategy"
    };
  }
  if (bundle.staging_status === "expired") {
    return {
      label,
      detail: "暂存已过期清理",
      tone: "muted",
      nextAction: "none"
    };
  }
  if (bundle.import_conflict || bundle.import_blocking_reason === "destination_exists") {
    if ((bundle.import_conflict_count ?? 0) > 0) {
      return {
        label,
        detail: t("有 {n} 个目标文件已存在，可重命名或跳过冲突", { n: bundle.import_conflict_count }),
        tone: "warning",
        nextAction: "choose_conflict_strategy"
      };
    }
    return {
      label,
      detail: "同名资料已存在，可重命名导入",
      tone: "warning",
      nextAction: "choose_conflict_strategy"
    };
  }
  if (bundle.import_blocking_reason === "destination_file_exists") {
    return {
      label,
      detail: "目标位置已有同名文件，可重命名或跳过冲突",
      tone: "warning",
      nextAction: "choose_conflict_strategy"
    };
  }
  if (bundle.can_import_now) {
    return {
      label,
      detail: "可导入，导入前仍需要确认",
      tone: "ready",
      nextAction: "import"
    };
  }
  if (bundle.import_allowed) {
    return {
      label,
      detail: "已暂存，等待本机应用申请导入",
      tone: "pending",
      nextAction: "wait_for_adapter"
    };
  }
  return {
    label,
    detail: bundle.import_blocking_reason === "not_importable"
      ? "已暂存，只能保存，不能直接导入"
      : "已暂存，但缺少导入权限或包含敏感内容",
    tone: "muted",
    nextAction: "none"
  };
}

export function bundleImportStrategyLabel(strategy: string) {
  if (strategy === "reject") return "不覆盖";
  if (strategy === "rename") return "重命名";
  if (strategy === "skip_conflicts") return "跳过冲突";
  return strategy;
}

/**
 * 收件箱中仍需用户处理的资料包（未导入，或导入失败可重试）
 * Bundles that still need user action in the inbox (not yet imported, or a failed import that can be retried)
 */
export function isPendingInboxBundle(bundle: ReceivedBundleDto) {
  return bundle.staging_status === "saved" || bundle.staging_status === "import_failed";
}

export function bundleRollbackBlockingLabel(reason: string | null) {
  if (reason === "destination_missing") return "目标已不存在";
  if (reason === "imported_file_missing") return "部分文件不在原位";
  if (reason === "imported_file_modified") return "文件已修改，无法撤回";
  if (reason === "imported_file_unverified") return "无法核对文件，已保留";
  if (reason === "receipt_unverified") return "导入记录缺少校验信息，已保留文件";
  if (reason === "no_imported_files") return "本次没有写入文件";
  if (reason === "import_changed") return "导入记录已变更，请重新确认";
  if (reason === "already_rolled_back") return "已撤回";
  return "不可撤回";
}

/** Some failures happen after preview, for example when another app saves an edit. */
export function rollbackFailureLabel(error: string) {
  const reason = error.match(/^资料包不能撤回: ([a-z_]+)$/)?.[1];
  return reason ? bundleRollbackBlockingLabel(reason) : error;
}

export function bundleCanUseImportStrategy(bundle: ReceivedBundleDto, strategy: string) {
  return bundle.import_conflict_strategies.includes(strategy);
}

export function bundleImportPlanLine(bundle: ReceivedBundleDto) {
  if (bundle.staging_status !== "saved" && bundle.staging_status !== "import_failed") return null;
  if (bundle.import_conflict_count > 0) {
    const conflicted = bundle.import_plan_files
      .filter((file) => file.destination_exists)
      .slice(0, 2)
      .map((file) => file.manifest_path);
    return conflicted.length > 0
      ? `冲突：${conflicted.join("、")}${bundle.import_conflict_count > conflicted.length ? " 等" : ""}`
      : `冲突文件 ${bundle.import_conflict_count} 个`;
  }
  if (bundle.can_import_now && bundle.import_plan_files.length > 0) {
    return `将导入 ${bundle.import_plan_files.length} 个文件`;
  }
  if (bundle.import_destination && bundle.import_allowed) {
    return "已生成导入计划";
  }
  return null;
}

export function markBundleDeleted(bundle: ReceivedBundleDto): ReceivedBundleDto {
  return {
    ...bundle,
    staging_status: "deleted",
    can_import_now: false
  };
}

export function markBundleImportFailed(bundle: ReceivedBundleDto): ReceivedBundleDto {
  return {
    ...bundle,
    staging_status: "import_failed",
    can_import_now: bundle.import_allowed && !bundle.import_conflict && (bundle.import_conflict_count ?? 0) === 0
  };
}

export const BUNDLE_TYPES = [
  ["skill", "Skill"],
  ["session", "会话"],
  ["workspace", "工作区"],
  ["agent_profile", "Agent 配置"],
  ["config_snapshot", "配置快照"]
] as const;

export function bundleTypeLabel(type: string, t: Translate = sourceText) {
  const match = BUNDLE_TYPES.find(([key]) => key === type);
  return match ? t(match[1]) : type;
}
