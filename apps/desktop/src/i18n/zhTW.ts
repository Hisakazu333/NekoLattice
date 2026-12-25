/* 繁體中文。键是简体原文，按界面分区放在 zhTW/ 下 */
import { host } from "./zhTW/host.ts";
import { messages } from "./zhTW/messages.ts";
import { pages } from "./zhTW/pages.ts";
import { prefs } from "./zhTW/prefs.ts";
import { shell } from "./zhTW/shell.ts";

export const ZH_TW_DICT: Readonly<Record<string, string>> = { ...shell, ...pages, ...prefs, ...messages, ...host };
