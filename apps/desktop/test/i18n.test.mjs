import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { host } from "../src/i18n/en/host.ts";
import {
  DICTIONARIES,
  LOCALE_OPTIONS,
  LOCALE_STORAGE_KEY,
  normalizeLocale,
  readInitialLocale,
  sourceText,
  translate,
  writeLocale
} from "../src/i18n/index.ts";
import { hostSentences, uiStrings } from "./i18nSources.mjs";

const HAN = /[\u4e00-\u9fff]/;
const LANGUAGES = Object.keys(DICTIONARIES);
const FORMS = { es: 2, fr: 2, de: 2, en: 2, "pt-BR": 2, ru: 3 };
const slots = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

/** 临时换掉全局的 window / document，测试结束后还原 */
function stubGlobal(t, property, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, property);
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, property, previous);
    else delete globalThis[property];
  });
  Object.defineProperty(globalThis, property, { configurable: true, value });
}

test("ten languages are offered, each named in its own script", () => {
  assert.deepEqual(LOCALE_OPTIONS.map((item) => item.id), ["zh-CN", "zh-TW", "en", "ja", "ko", "es", "fr", "de", "pt-BR", "ru"]);
  assert.deepEqual(LANGUAGES, LOCALE_OPTIONS.map((item) => item.id).filter((id) => id !== "zh-CN"));
  const names = LOCALE_OPTIONS.map((item) => item.label);
  assert.equal(new Set(names).size, names.length);
  for (const name of ["简体中文", "繁體中文", "English", "日本語", "한국어", "Français", "Русский"]) assert.ok(names.includes(name));
});

test("every dictionary shares exact non-empty key sets, placeholders and plural forms", () => {
  const keys = Object.keys(DICTIONARIES.en).sort();
  assert.ok(keys.length > 200);
  for (const language of LANGUAGES) {
    const dict = DICTIONARIES[language];
    assert.deepEqual(Object.keys(dict).sort(), keys, `${language} has a different key set`);
    for (const key of keys) {
      assert.doesNotMatch(key, /\bNekoDrop\b/i, "the source UI must use the current product name");
      assert.doesNotMatch(dict[key], /\bNekoDrop\b/i, `${language} still shows the old product name`);
      const forms = dict[key].split("|");
      if (forms.length > 1) {
        assert.equal(forms.length, FORMS[language], `${language} has the wrong number of plural forms for ${key}`);
        assert.match(key, /\{(n|count)\}/, `${language} pluralises ${key} without a number`);
      }
      for (const form of forms) {
        assert.ok(form.trim().length > 0, `${language} missing text for ${key}`);
        assert.deepEqual(slots(form), slots(key), `${language} placeholders differ for ${key}`);
      }
      // 日文、繁体本来就有汉字；别的语言里出现汉字就是漏翻
      if (language !== "ja" && language !== "zh-TW") assert.doesNotMatch(dict[key], HAN, `${language} still has Chinese for ${key}`);
    }
  }
});

test("every Chinese string the interface can show has an entry, and none is glued together outside t()", () => {
  const { found, glued } = uiStrings();
  assert.ok(found.size > 500, "the scan should see the whole interface");
  const missing = [...found].filter(([text]) => !Object.hasOwn(DICTIONARIES.en, text)).map(([text, where]) => `${where} ${text}`);
  assert.deepEqual(missing, [], "add these to every language in src/i18n");
  assert.deepEqual(glued, [], "use t(\"…{name}…\", { name }) instead of a template string");
  const used = new Set([...found.keys(), ...Object.keys(host)]);
  assert.deepEqual(Object.keys(DICTIONARIES.en).filter((key) => !used.has(key)), [], "these entries are no longer used");
});

test("host errors are matched back to their entry in every language", () => {
  const sentences = hostSentences();
  assert.ok(sentences.size > 150, "the scan should see the host errors");
  const missing = [...sentences].filter(([sample]) => HAN.test(translate("en", sample))).map(([sample, where]) => `${where} ${sample}`);
  assert.deepEqual(missing, [], "add these to the host area in src/i18n");
  // 拼在里面的另一句报错接着翻；名字和路径原样留下
  assert.equal(translate("en", "对方拒绝配对：未提供原因"), "Pairing declined: No reason given");
  assert.equal(translate("en", "路径不存在：/资料/甲.txt"), "Path not found: /资料/甲.txt");
  assert.equal(
    translate("de", "Windows 不安全路径：路径片段使用了 Windows 保留名称：CON。请重命名文件/文件夹后再发送，或重新选择正确路径。"),
    "Unter Windows unsicherer Pfad: ein Teil des Pfads ist ein von Windows reservierter Name: CON. Benenne die Datei oder den Ordner um oder wähle einen anderen Pfad."
  );
  // 认不出的句子原样显示，不吞掉
  assert.equal(translate("en", "没见过的报错"), "没见过的报错");
});

test("connection errors from old and new histories use the current wording in all ten languages", () => {
  const messages = [
    "对方连接已中断。请确认对方 NekoLattice 正在运行、收件已开启；如果设备显示离线，请刷新附近设备或重新复制连接码后再发送。",
    "无法连接对方电脑。请确认对方 NekoLattice 正在运行、收件已开启、防火墙允许访问，且两台设备网络互通。"
  ];
  for (const { id } of LOCALE_OPTIONS) {
    for (const message of messages) {
      const current = translate(id, message);
      assert.equal(current, id === "zh-CN" ? message : DICTIONARIES[id][message]);
      assert.equal(translate(id, message.replace("NekoLattice", "NekoDrop")), current);
      assert.doesNotMatch(current, /NekoDrop/i);
    }
    assert.equal(translate(id, "NekoDrop 文本 063616.txt"), "NekoDrop 文本 063616.txt");
    assert.ok(translate(id, "路径不存在：/NekoDrop/备注.txt").includes("/NekoDrop/备注.txt"));
  }
});

test("translate supports the source language, variable interpolation and plural forms", () => {
  assert.equal(translate("zh-CN", "发给 {name}", { name: "MacBook" }), "发给 MacBook");
  assert.equal(translate("zh-TW", "发给 {name}", { name: "MacBook" }), "發給 MacBook");
  assert.equal(translate("en", "发给 {name}", { name: "MacBook" }), "To MacBook");
  assert.equal(translate("ja", "发给 {name}", { name: "MacBook" }), "MacBook へ");
  assert.equal(sourceText("发给 {name}", { name: "MacBook" }), "发给 MacBook");
  const files = (locale, n) => translate(locale, "{n} 个文件", { n });
  assert.deepEqual([1, 2].map((n) => files("en", n)), ["1 file", "2 files"]);
  assert.deepEqual([0, 1, 2].map((n) => files("fr", n)), ["0 fichier", "1 fichier", "2 fichiers"]);
  assert.deepEqual([1, 3, 5, 11, 21].map((n) => files("ru", n)), ["1 файл", "3 файла", "5 файлов", "11 файлов", "21 файл"]);
  assert.equal(files("ko", 1), "파일 1개");
});

test("typing the send shortcut finds the send rows in every language", () => {
  for (const { id } of LOCALE_OPTIONS) {
    assert.ok(translate(id, "发送文件给 {name}…").includes(translate(id, "发送文件给")), `${id}: the prefilled query must match its rows`);
  }
});

test("relay disclosure names what n0 can see in every language", () => {
  for (const key of ["内容端到端加密；元数据对中继可见：n0 公共中继能看到 IP 和连接时间。", "打不通直连时走 n0 中继：它只转发密文，但看得到 IP 和连接时间。", "n0 能看到 IP 和连接时间"]) {
    for (const { id } of LOCALE_OPTIONS) {
      assert.match(translate(id, key), /n0/, `${id} must name the relay`);
      assert.match(translate(id, key), /IP/, `${id} must say the IP address is visible`);
    }
  }
});

test("system language picks the closest supported one, and English when none matches", () => {
  const cases = {
    "ja-JP": "ja", "ko-KR": "ko", "es-MX": "es", "fr-CA": "fr", "de-AT": "de", "pt-PT": "pt-BR", "pt-BR": "pt-BR", "ru-RU": "ru", "en-GB": "en",
    "zh-Hans-CN": "zh-CN", "zh-SG": "zh-CN", "zh-HK": "zh-TW", "zh-Hant": "zh-TW", "zh-TW": "zh-TW", "it-IT": null, "": null
  };
  for (const [raw, expected] of Object.entries(cases)) assert.equal(normalizeLocale(raw), expected, raw);
});

test("readInitialLocale respects stored locale and falls back to navigator.language", (t) => {
  const store = new Map();
  const window = { localStorage: { getItem: (key) => store.get(key) ?? null }, navigator: { language: "en-US" } };
  stubGlobal(t, "window", window);
  assert.equal(readInitialLocale(), "en");
  window.navigator = { language: "zh-TW" };
  assert.equal(readInitialLocale(), "zh-TW");
  window.navigator = { language: "it-IT", languages: ["it-IT"] };
  assert.equal(readInitialLocale(), "en");
  store.set(LOCALE_STORAGE_KEY, "zh-CN");
  assert.equal(readInitialLocale(), "zh-CN");
});

test("readInitialLocale falls back to the first supported OS preference when storage is blocked", (t) => {
  stubGlobal(t, "window", {
    get localStorage() { throw new Error("storage unavailable"); },
    navigator: { language: "it-IT", languages: ["it-IT", "zh-HK", "en-US"] }
  });
  assert.equal(readInitialLocale(), "zh-TW");
});

test("writeLocale updates the document language even when storage is blocked", (t) => {
  stubGlobal(t, "window", { localStorage: { setItem() { throw new Error("storage unavailable"); } } });
  stubGlobal(t, "document", { documentElement: { lang: "zh-CN" } });
  writeLocale("zh-TW");
  assert.equal(globalThis.document.documentElement.lang, "zh-TW");
});

test("settings list every language from LOCALE_OPTIONS and save the choice", () => {
  const settings = readFileSync(new URL("../src/prefs/GeneralPanes.tsx", import.meta.url), "utf8");
  assert.match(settings, /LOCALE_OPTIONS\.map/);
  assert.match(settings, /value=\{ctx\.locale\} options=\{locales\} onChange=\{ctx\.setLocale\}/);
});

test("system file pickers are titled in the interface language", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const sources = ["../src/context/composer.ts", "../src/context/settings.ts", "../src/shell/actions.ts", "../src/pages/pair/CodeLink.tsx", "../src/prefs/SharePanes.tsx", "../src/pages/SelfPage.tsx"].map(read).join("\n");
  const calls = sources.match(/\("select_(send_files|send_folders|receive_dir|manual_bundle_source_dir|remote_access_shared_root)"[^)]*/g) ?? [];
  assert.ok(calls.length >= 5);
  for (const call of calls) assert.match(call, /\{ title: (ctx\.)?t\(/);
  const host = read("../src-tauri/src/commands/settings.rs") + read("../src-tauri/src/commands/remote_access_host.rs");
  assert.equal((host.match(/title: Option<String>/g) ?? []).length, 6);
  assert.match(read("../src/shell/AccessNotice.tsx"), /title: t\("选择授权的子文件夹"\)/);
  assert.match(host, /Decision::Grant[\s\S]*?PathDialogKind::SharedFolder,[\s\S]*?title\.as_deref\(\)/);
});
