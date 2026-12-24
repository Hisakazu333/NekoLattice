/* Español。键是简体原文，按界面分区放在 es/ 下 */
import { host } from "./es/host.ts";
import { messages } from "./es/messages.ts";
import { pages } from "./es/pages.ts";
import { prefs } from "./es/prefs.ts";
import { shell } from "./es/shell.ts";

export const ES_DICT: Readonly<Record<string, string>> = { ...shell, ...pages, ...prefs, ...messages, ...host };
