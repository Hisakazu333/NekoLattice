/* 한국어。键是简体原文，按界面分区放在 ko/ 下 */
import { host } from "./ko/host.ts";
import { messages } from "./ko/messages.ts";
import { pages } from "./ko/pages.ts";
import { prefs } from "./ko/prefs.ts";
import { shell } from "./ko/shell.ts";

export const KO_DICT: Readonly<Record<string, string>> = { ...shell, ...pages, ...prefs, ...messages, ...host };
