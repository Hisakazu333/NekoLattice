import { useRef, useState } from "react";
import { invokeCommand } from "../tauri";
import { keepIfEqual, errorMessage, type BusyMode } from "./helpers";
import { localBridgeStatusLabel } from "../localBridgeState";
import type { Translate } from "../i18n";
import type {
  LocalBridgeRuntimeStatusDto,
  LocalBridgeAuthorizationDto,
  LocalBridgeAuthorizationListDto,
  LocalBridgePendingActionDto,
  LocalBridgePendingActionListDto,
  LocalBridgePendingActionResultListDto,
  LocalBridgePendingActionResultDto,
  LocalBridgeResponseDto,
} from "../types";

interface BridgeDeps {
  setBusy: (mode: BusyMode | null) => void;
  setError: (message: string | null) => void;
  setToast: (message: string | null) => void;
  refreshDirectoryState: () => Promise<void>;
  t: Translate;
}

export function useBridgeDomain(deps: BridgeDeps) {
  const { setBusy, setError, setToast, refreshDirectoryState, t } = deps;
  const deciding = useRef(false);
  const sequence = useRef({ status: 0, grants: 0, actions: 0, results: 0 });

  const [localBridgeCheck, setLocalBridgeCheck] = useState<string | null>(null);

  const [localBridgeActionResults, setLocalBridgeActionResults] = useState<LocalBridgePendingActionResultDto[]>([]);

  const [localBridgePendingActions, setLocalBridgePendingActions] = useState<LocalBridgePendingActionDto[]>([]);

  const [localBridgeAuthorizations, setLocalBridgeAuthorizations] = useState<LocalBridgeAuthorizationDto[]>([]);

  const [localBridgeStatus, setLocalBridgeStatus] = useState<LocalBridgeRuntimeStatusDto | null>(null);

  async function refreshLocalBridgeStatus() {
    const id = ++sequence.current.status;
    const status = await invokeCommand<LocalBridgeRuntimeStatusDto>("get_local_bridge_runtime_status");
    if (id !== sequence.current.status) return;
    setLocalBridgeStatus((current) => keepIfEqual(current, status));
  }

  async function refreshLocalBridgeAuthorizations() {
    const id = ++sequence.current.grants;
    const response = await invokeCommand<LocalBridgeAuthorizationListDto>("list_local_bridge_authorizations");
    if (id === sequence.current.grants) setLocalBridgeAuthorizations((current) => keepIfEqual(current, response.authorizations));
  }

  async function refreshLocalBridgePendingActions() {
    const id = ++sequence.current.actions;
    const response = await invokeCommand<LocalBridgePendingActionListDto>("list_local_bridge_pending_actions");
    if (id === sequence.current.actions) setLocalBridgePendingActions((current) => keepIfEqual(current, response.actions));
  }

  async function refreshLocalBridgeActionResults() {
    const id = ++sequence.current.results;
    const response = await invokeCommand<LocalBridgePendingActionResultListDto>("list_local_bridge_pending_action_results");
    if (id === sequence.current.results) setLocalBridgeActionResults((current) => keepIfEqual(current, response.results));
  }

  async function runLocalBridgeSelfCheck() {
    setBusy("open");
    setError(null);
    try {
      const response = await invokeCommand<LocalBridgeResponseDto>("handle_local_bridge_request", {
        requestJson: JSON.stringify({
          "kind": "devices.list",
          "payload": {
            request_id: `settings-self-check-${Date.now()}`,
            trusted_only: true,
            client: {
              client_id: "nekodrop.settings",
              display_name: "NekoLattice Settings"
            }
          }
        })
      });
      setLocalBridgeCheck(
        response.authorization_code
          ? `${t(localBridgeStatusLabel(response.status))} · ${t("授权码 {code}", { code: response.authorization_code })}`
          : [
            t(localBridgeStatusLabel(response.status)),
            t("{n} 台可信设备", { n: response.devices.length }),
            t("{n} 个暂存资料包", { n: response.staged_bundles.length })
          ].join(" · ")
      );
      await refreshLocalBridgeStatus();
    } catch (nextError) {
      setLocalBridgeCheck("自测失败");
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }

  async function confirmLocalBridgeAuthorization(decisionId: number, code: string | null) {
    if (deciding.current || (code !== null && !code.trim())) return;
    deciding.current = true;
    setBusy("open");
    setError(null);
    try {
      if (code === null) {
        await invokeCommand<void>("decline_local_bridge_authorization", { decisionId });
        setToast("已拒绝该请求");
      } else {
        const auth = await invokeCommand<LocalBridgeAuthorizationDto>("confirm_local_bridge_authorization", {
          decisionId, authorizationCode: code.trim()
        });
        setToast(t("已授权 {name}", { name: auth.display_name }));
      }
      setLocalBridgeStatus(current => current?.pending_authorization?.decision_id === decisionId
        ? { ...current, pending_authorization_client: null, pending_authorization: null } : current);
    } catch (nextError) {
      const message = errorMessage(nextError);
      // An invalid code belongs to this prompt. A global toast would survive a successful retry.
      if (code !== null && message === "授权码不匹配") return "code_mismatch" as const;
      setError(message);
    } finally {
      await Promise.allSettled([refreshLocalBridgeStatus(), refreshLocalBridgeAuthorizations()]);
      deciding.current = false;
      setBusy(null);
    }
  }

  async function removeLocalBridgePendingAction(action: LocalBridgePendingActionDto) {
    setBusy("open");
    setError(null);
    try {
      const response = await invokeCommand<{ actions: LocalBridgePendingActionDto[]; removed: boolean }>("remove_local_bridge_pending_action", {
        requestId: action.request_id
      });
      sequence.current.actions++;
      setLocalBridgePendingActions((current) => keepIfEqual(current, response.actions));
      setToast(response.removed ? "已处理该请求" : "请求已过期或已处理");
      await refreshLocalBridgeStatus();
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }

  async function respondLocalBridgePendingAction(action: LocalBridgePendingActionDto, accept: boolean) {
    if (deciding.current) return;
    deciding.current = true;
    setBusy("open");
    setError(null);
    try {
      const response = await invokeCommand<{
        handled: boolean;
        accepted: boolean;
        actions: LocalBridgePendingActionDto[];
      }>("respond_local_bridge_pending_action", {
        reviewed: action,
        accept
      });
      sequence.current.actions++;
      setLocalBridgePendingActions((current) => keepIfEqual(current, response.actions));
      setToast(!response.handled ? "请求已过期或已处理" : response.accepted ? "已允许并执行该请求" : "已拒绝该请求");
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      await Promise.allSettled([refreshLocalBridgeStatus(), refreshLocalBridgePendingActions(),
        refreshLocalBridgeActionResults(), refreshDirectoryState()]);
      deciding.current = false;
      setBusy(null);
    }
  }

  async function revokeLocalBridgeAuthorization(authorization: LocalBridgeAuthorizationDto, scope: string) {
    setBusy("open");
    setError(null);
    try {
      const response = await invokeCommand<{ authorizations: LocalBridgeAuthorizationDto[]; revoked: boolean }>("revoke_local_bridge_authorization", {
        clientId: authorization.client_id,
        appKind: authorization.app_kind,
        scope
      });
      sequence.current.grants++;
      setLocalBridgeAuthorizations((current) => keepIfEqual(current, response.authorizations));
      setToast(response.revoked ? "已撤销授权" : "请求已过期或已处理");
      await refreshLocalBridgeStatus();
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }

  async function pruneLocalBridgeAuthorizations() {
    setBusy("open");
    setError(null);
    try {
      const response = await invokeCommand<LocalBridgeAuthorizationListDto>("prune_local_bridge_authorizations");
      sequence.current.grants++;
      setLocalBridgeAuthorizations((current) => keepIfEqual(current, response.authorizations));
      setLocalBridgeCheck(response.pruned_count > 0 ? t("已清理 {n} 条过期授权", { n: response.pruned_count }) : "没有过期授权");
      setToast(response.pruned_count > 0 ? t("已清理 {n} 条过期授权", { n: response.pruned_count }) : "没有过期授权");
      await refreshLocalBridgeStatus();
      await refreshLocalBridgeActionResults();
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setBusy(null);
    }
  }
  return {
    localBridgeStatus, setLocalBridgeStatus,
    localBridgeAuthorizations, setLocalBridgeAuthorizations,
    localBridgePendingActions, setLocalBridgePendingActions,
    localBridgeActionResults, setLocalBridgeActionResults,
    localBridgeCheck, setLocalBridgeCheck,
    refreshLocalBridgeStatus, refreshLocalBridgeAuthorizations,
    refreshLocalBridgePendingActions, refreshLocalBridgeActionResults,
    runLocalBridgeSelfCheck, confirmLocalBridgeAuthorization,
    removeLocalBridgePendingAction, respondLocalBridgePendingAction,
    revokeLocalBridgeAuthorization, pruneLocalBridgeAuthorizations,
  };
}

