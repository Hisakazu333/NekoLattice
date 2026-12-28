/* Français。键是简体原文，按界面分区放在 fr/ 下 */
import { host } from "./fr/host.ts";
import { messages } from "./fr/messages.ts";
import { pages } from "./fr/pages.ts";
import { prefs } from "./fr/prefs.ts";
import { shell } from "./fr/shell.ts";

export const FR_DICT: Readonly<Record<string, string>> = { ...shell, ...pages, ...prefs, ...messages, ...host };
