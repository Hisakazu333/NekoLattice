import { useEffect, useState } from "react";
import { errorMessage } from "../../context/helpers";
import { invokeCommand } from "../../tauri";
import { readTicket } from "./ticket";

/** Keep the picker disabled until the host has accepted this exact input.
 * The check does not contact the other device or a relay. */
export function useValidatedTicket(text: string, deviceId: string | undefined) {
  const read = readTicket(text);
  const own = read !== null && read.deviceId !== null && read.deviceId === deviceId;
  const [verdict, setVerdict] = useState<{ text: string; error: string | null } | null>(null);
  const eligible = !!read && !own;
  useEffect(() => {
    setVerdict(null);
    if (!eligible) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void invokeCommand("validate_connection_code", { connectionCode: text.trim() })
        .then(() => { if (active) setVerdict({ text, error: null }); })
        .catch(cause => { if (active) setVerdict({ text, error: errorMessage(cause) }); });
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [text, eligible]);
  const checking = eligible && verdict?.text !== text;
  const problem = eligible && verdict?.text === text ? verdict.error : null;
  const ticket = eligible && !checking && !problem ? read : null;
  return { own, checking, problem, ticket };
}
