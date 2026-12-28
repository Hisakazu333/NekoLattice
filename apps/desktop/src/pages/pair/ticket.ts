/* 看懂对方的收件码：只为了在界面上说清连的是谁、走什么路，真正的校验和连接都在宿主
   （crates/nekolattice-network/src/connection_ticket.rs，两边的字段名必须一致）。没有界面，方便单独测试。 */

export interface Ticket {
  /** lan：同一个网络直接连；wan：跨网 */
  way: "lan" | "wan";
  /** 码里写了中继地址：打洞不通时从中继走 */
  relay: boolean;
  deviceId: string | null;
  name: string | null;
  platform: string | null;
}

const PREFIX = "nekodrop-v1";
/** 宿主也认直接写的「地址:端口」 */
const ADDRESS = /^(\[[0-9a-f:]+\]|[^\s:;=]+):(\d{1,5})$/i;
const isPort = (port: number) => Number.isInteger(port) && port > 0 && port < 65536;

export function readTicket(text: string): Ticket | null {
  if (text.length > 16_384) return null;
  const plain = ADDRESS.exec(text.trim());
  if (plain) return isPort(Number(plain[2])) ? { way: "lan", relay: false, deviceId: null, name: plain[1], platform: null } : null;
  const [prefix, ...parts] = text.trim().split(";");
  if (prefix !== PREFIX) return null;
  const fields = new Map<string, string>();
  for (const part of parts) {
    const at = part.indexOf("=");
    if (at < 1) return null;
    try {
      const key = part.slice(0, at);
      const value = decodeURIComponent(part.slice(at + 1));
      if (fields.has(key) || /[\u0000-\u001f\u007f]/.test(value)) return null;
      fields.set(key, value);
    } catch {
      return null;
    }
  }
  const filled = (key: string) => fields.get(key)?.trim() || null;
  const transport = filled("transport");
  const usable = transport === "tcp"
    ? filled("host") !== null && /^\d{1,5}$/.test(fields.get("port") ?? "") && isPort(Number(filled("port")))
    : transport === "iroh" && /^(?:[0-9a-f]{64}|[a-z2-7]{52})$/i.test(filled("node") ?? "");
  if (!usable) return null;
  return {
    way: transport === "tcp" ? "lan" : "wan",
    relay: transport === "iroh" && filled("relay") !== null,
    deviceId: filled("device_id"),
    name: filled("name"),
    platform: filled("platform")
  };
}
