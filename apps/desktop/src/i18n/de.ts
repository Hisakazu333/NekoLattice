/* Deutsch。键是简体原文，按界面分区放在 de/ 下 */
import { host } from "./de/host.ts";
import { messages } from "./de/messages.ts";
import { pages } from "./de/pages.ts";
import { prefs } from "./de/prefs.ts";
import { shell } from "./de/shell.ts";

export const DE_DICT: Readonly<Record<string, string>> = { ...shell, ...pages, ...prefs, ...messages, ...host };
