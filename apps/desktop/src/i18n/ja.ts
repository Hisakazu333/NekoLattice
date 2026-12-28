/* 日本語。键是简体原文，按界面分区放在 ja/ 下 */
import { host } from "./ja/host.ts";
import { messages } from "./ja/messages.ts";
import { pages } from "./ja/pages.ts";
import { prefs } from "./ja/prefs.ts";
import { shell } from "./ja/shell.ts";

export const JA_DICT: Readonly<Record<string, string>> = { ...shell, ...pages, ...prefs, ...messages, ...host };
