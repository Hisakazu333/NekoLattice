/* Português (Brasil)。键是简体原文，按界面分区放在 ptBR/ 下 */
import { host } from "./ptBR/host.ts";
import { messages } from "./ptBR/messages.ts";
import { pages } from "./ptBR/pages.ts";
import { prefs } from "./ptBR/prefs.ts";
import { shell } from "./ptBR/shell.ts";

export const PT_BR_DICT: Readonly<Record<string, string>> = { ...shell, ...pages, ...prefs, ...messages, ...host };
