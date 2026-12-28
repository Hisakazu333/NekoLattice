/* Русский。键是简体原文，按界面分区放在 ru/ 下 */
import { host } from "./ru/host.ts";
import { messages } from "./ru/messages.ts";
import { pages } from "./ru/pages.ts";
import { prefs } from "./ru/prefs.ts";
import { shell } from "./ru/shell.ts";

export const RU_DICT: Readonly<Record<string, string>> = { ...shell, ...pages, ...prefs, ...messages, ...host };
