/* English。键是简体原文，按界面分区放在 en/ 下 */
import { host } from "./en/host.ts";
import { messages } from "./en/messages.ts";
import { pages } from "./en/pages.ts";
import { prefs } from "./en/prefs.ts";
import { shell } from "./en/shell.ts";

export const EN_DICT: Readonly<Record<string, string>> = { ...shell, ...pages, ...prefs, ...messages, ...host };
