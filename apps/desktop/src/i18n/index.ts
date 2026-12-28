/* 界面语言。词条的键就是简体原文，每种语言一份字典（<语言>.ts 汇总 <语言>/ 下按界面分区的几份）。
   - 漏了词条时先退到英文，再退到原文；test/i18n.test.mjs 保证不会漏。
   - 有单复数变化的语言用「|」分开写几种形式，按 n 或 count 选，例如 "{n} file|{n} files"。
   - 宿主（Rust）报的错是拼好的中文句子，按 host 分区里带 {占位} 的词条反过来匹配再翻译。 */
import { DE_DICT } from "./de.ts";
import { EN_DICT } from "./en.ts";
import { ES_DICT } from "./es.ts";
import { FR_DICT } from "./fr.ts";
import { JA_DICT } from "./ja.ts";
import { KO_DICT } from "./ko.ts";
import { PT_BR_DICT } from "./ptBR.ts";
import { RU_DICT } from "./ru.ts";
import { ZH_TW_DICT } from "./zhTW.ts";
import { host as HOST_ENTRIES } from "./en/host.ts";

export type Locale = "zh-CN" | "zh-TW" | "en" | "ja" | "ko" | "es" | "fr" | "de" | "pt-BR" | "ru";
export type TextVars = Record<string, string | number>;
export type Translate = (text: string, vars?: TextVars) => string;

export const LOCALE_STORAGE_KEY = "nekodrop.locale";

/** 名字一律用这种语言自己的写法，选错了语言也认得出来 */
export const LOCALE_OPTIONS: ReadonlyArray<{ id: Locale; label: string }> = [
  { id: "zh-CN", label: "简体中文" },
  { id: "zh-TW", label: "繁體中文" },
  { id: "en", label: "English" },
  { id: "ja", label: "日本語" },
  { id: "ko", label: "한국어" },
  { id: "es", label: "Español" },
  { id: "fr", label: "Français" },
  { id: "de", label: "Deutsch" },
  { id: "pt-BR", label: "Português (Brasil)" },
  { id: "ru", label: "Русский" }
];

/** 简体是原文，没有字典 */
export const DICTIONARIES: Readonly<Record<Exclude<Locale, "zh-CN">, Readonly<Record<string, string>>>> = {
  "zh-TW": ZH_TW_DICT,
  en: EN_DICT,
  ja: JA_DICT,
  ko: KO_DICT,
  es: ES_DICT,
  fr: FR_DICT,
  de: DE_DICT,
  "pt-BR": PT_BR_DICT,
  ru: RU_DICT
};

export function normalizeLocale(raw: string | null | undefined): Locale | null {
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const exact = LOCALE_OPTIONS.find((option) => option.id.toLowerCase() === lower);
  if (exact) return exact.id;
  if (/^zh\b/.test(lower)) return /^zh-(tw|hk|mo)\b|hant/.test(lower) ? "zh-TW" : "zh-CN";
  const base = lower.split(/[-_]/)[0];
  if (base === "pt") return "pt-BR";
  return LOCALE_OPTIONS.find((option) => option.id === base)?.id ?? null;
}

export function readInitialLocale(): Locale {
  if (typeof window === "undefined") return "zh-CN";
  try {
    const saved = normalizeLocale(window.localStorage.getItem(LOCALE_STORAGE_KEY));
    if (saved) return saved;
  } catch {
    // Storage can be unavailable even when browser language preferences are readable.
  }
  const preferred = window.navigator?.languages?.length ? window.navigator.languages : [window.navigator?.language];
  for (const preference of preferred) {
    const locale = normalizeLocale(preference);
    if (locale) return locale;
  }
  // 系统用的是还没翻译的语言：英文比中文更可能看得懂
  return preferred.some(Boolean) ? "en" : "zh-CN";
}

export function writeLocale(locale: Locale) {
  if (typeof document !== "undefined") {
    document.documentElement.lang = locale;
  }
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    }
  } catch {
    /* ignore storage failures */
  }
}

function interpolate(template: string, vars?: TextVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    key in vars ? String(vars[key]) : `{${key}}`
  );
}

const pluralRules = new Map<Locale, Intl.PluralRules>();

/** 两种形式是 单数|复数；三种（俄语）是 1|2–4|其余 */
function pickForm(locale: Locale, template: string, vars?: TextVars): string {
  if (!template.includes("|")) return template;
  const forms = template.split("|");
  const count = Number(vars?.n ?? vars?.count);
  if (!Number.isFinite(count)) return forms[forms.length - 1];
  let rules = pluralRules.get(locale);
  if (!rules) pluralRules.set(locale, rules = new Intl.PluralRules(locale));
  const category = rules.select(count);
  if (category === "one") return forms[0];
  return forms.length > 2 && category === "few" ? forms[1] : forms[forms.length - 1];
}

function entryOf(locale: Exclude<Locale, "zh-CN">, text: string): string | undefined {
  const own = DICTIONARIES[locale];
  if (Object.hasOwn(own, text)) return own[text];
  return Object.hasOwn(EN_DICT, text) ? EN_DICT[text] : undefined;
}

let hostTemplates: Array<{ key: string; names: string[]; pattern: RegExp }> | null = null;

/** 带占位的宿主词条编成正则；固定文字多的排前面，免得被更笼统的句子先吃掉 */
function hostPatterns() {
  hostTemplates ??= Object.keys(HOST_ENTRIES)
    .filter((key) => key.includes("{"))
    .sort((a, b) => b.replace(/\{\w+\}/g, "").length - a.replace(/\{\w+\}/g, "").length)
    .map((key) => ({
      key,
      names: [...key.matchAll(/\{(\w+)\}/g)].map((match) => match[1]),
      pattern: new RegExp(`^${key.split(/\{\w+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("([\\s\\S]*?)")}$`)
    }));
  return hostTemplates;
}

function translateHost(locale: Exclude<Locale, "zh-CN">, text: string): string {
  if (!/[\u4e00-\u9fff]/.test(text)) return text;
  for (const { key, names, pattern } of hostPatterns()) {
    const match = pattern.exec(text);
    if (!match) continue;
    // {detail} 是另一句宿主报错，接着翻；其余占位是名字、路径、数字，原样放回去
    const vars = Object.fromEntries(names.map((name, i) => [name, name === "detail" ? translate(locale, match[i + 1]) : match[i + 1]]));
    return interpolate(pickForm(locale, entryOf(locale, key) ?? key, vars), vars);
  }
  return text;
}

export function translate(locale: Locale, text: string, vars?: TextVars): string {
  // 旧版历史保存的是完整报错。只映射词典里能精确匹配的提示，保留文件名和路径。
  if (text.includes("对方 NekoDrop 正在运行")) {
    const current = text.replace("对方 NekoDrop 正在运行", "对方 NekoLattice 正在运行");
    if (Object.hasOwn(HOST_ENTRIES, current)) text = current;
  }
  if (locale === "zh-CN") return interpolate(text, vars);
  const entry = entryOf(locale, text);
  if (entry === undefined) return vars ? interpolate(text, vars) : translateHost(locale, text);
  return interpolate(pickForm(locale, entry, vars), vars);
}

/** 不在界面里的调用（测试、默认参数）用它：直接给简体原文 */
export const sourceText: Translate = (text, vars) => translate("zh-CN", text, vars);
