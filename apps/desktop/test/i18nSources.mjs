/* 从源码里收集界面会显示的中文，给 i18n.test.mjs 核对有没有漏翻。
   - uiStrings()：前端按语法树找出的每一条中文，不管写没写在 t() 里——凡是会显示的都得有词条；
     确定不会显示的写进下面的例外，并说明原因。
   - hostSentences()：宿主（Rust）会当作错误或说明交给界面的句子，占位填成示例值。 */
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const HAN = /[\u4e00-\u9fff]/;
const root = (path) => fileURLToPath(new URL(path, import.meta.url));

/** 整个文件里的中文都不显示：现在的界面没有用到这些返回值，只剩判断逻辑在用 */
const UNSHOWN_FILES = new Set([
  "tauri.ts", // 不在桌面端里运行时的内部报错
  "transferFailureAdvice.ts", // 用中文关键词匹配宿主报错
  "transferProgress.ts", // 阶段名没有显示，界面只用里面的进度数字
  "updateCheck.ts", // 失败时界面显示自己的「连不上 GitHub」
  "shell/shareProbe.ts" // 用来匹配宿主报错的片段
]);

/** 文件里只有一部分会显示 */
const UNSHOWN_TEXT = {
  "bundleState.ts": (text) => ["冲突：", " 等", "冲突文件  个", "将导入  个文件", "已生成导入计划"].includes(text), // bundleImportPlanLine 的结果，现在的界面没有用它
  "context/helpers.ts": (text) => text === "取消", // 判断是不是用户自己取消的
  "context/AppContext.tsx": (text) => text.startsWith("useAppContext"), // 开发时的用法报错
  "localBridgeState.ts": (text) => !["可读取", "等待确认", "不支持"].includes(text), // 其余标签没有显示
  "networkPermissionHints.ts": (text) => !text.includes("；") && !["正在准备自动发现", "打开收件后会广播本机"].includes(text) // 短标签没有显示
};

export function uiStrings() {
  const src = root("../src/");
  const found = new Map();
  const glued = [];
  const files = readdirSync(src, { recursive: true }).map((file) => String(file).replaceAll("\\", "/"))
    .filter((file) => /\.tsx?$/.test(file) && !file.startsWith("i18n/")).sort();
  for (const file of files) {
    if (UNSHOWN_FILES.has(file)) continue;
    const source = ts.createSourceFile(file, readFileSync(src + file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const where = (node) => `${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`;
    const visit = (node, asKey) => {
      if (ts.isCallExpression(node) && /(^|\.)(t|tRef\.current)$/.test(node.expression.getText(source))) {
        node.arguments.forEach((argument, i) => visit(argument, i === 0));
        return;
      }
      // 命令面板的搜索别名：只拿来匹配输入，不显示
      if (ts.isPropertyAssignment(node) && node.name.getText(source) === "kw") return;
      if (ts.isTemplateExpression(node)) {
        const fixed = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join("");
        if (HAN.test(fixed) && !UNSHOWN_TEXT[file]?.(fixed)) glued.push(`${where(node)} ${node.getText(source)}`);
      } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isJsxText(node)) {
        // 只有标点的词条（书名号包着的名字）写在 t() 里才算
        const counts = HAN.test(node.text) || (asKey && /[\u3000-\u303f\uff00-\uffef]/.test(node.text));
        if (counts && (asKey || !UNSHOWN_TEXT[file]?.(node.text)) && !found.has(node.text)) found.set(node.text, where(node));
      }
      ts.forEachChild(node, (child) => visit(child, asKey));
    };
    visit(source, false);
  }
  return { found, glued };
}

/** 状态通报：界面按状态码自己写文案，不显示这些句子 */
const HOST_STATUS_FILES = /app_state|discovery\.rs|receive_connection|receive_decision|project_links|sidecar|text_snippet/;
const HOST_STATUS = new Set([
  "接收文件", "iroh 跨网", "等待接收中", "收件已打开，等待连接", "正在取消接收", "收件已关闭", "正在取消发送",
  "已接受，等待对方开始发送", "已拒绝这次传输", "接收失败", "正在连接对方电脑", "发送完成，对方已校验落盘",
  "接收连接准备失败：{error}", "接收监听异常：{error}", "连接中断，正在自动重试 {retry_number}/{retry_limit}：{}",
  // 拿来匹配系统报错的片段
  "连接尝试失败", "积极拒绝", "由于连接方在一段时间后没有正确答复", "由于目标计算机积极拒绝", "无法访问目标主机", "权限", "路径不存在",
  // 认不出系统时的默认设备名；是数据，会发给对方
  "这台电脑"
]);

export function hostSentences() {
  const found = new Map();
  for (const folder of ["../src-tauri/src/", "../../../crates/nekolattice-storage/src/", "../../../crates/nekolattice-service/src/"]) {
    collectHost(root(folder), found, folder.startsWith("../../../"));
  }
  return found;
}

function collectHost(base, found, workspaceOnly) {
  const files = readdirSync(base, { recursive: true }).map((file) => String(file).replaceAll("\\", "/"))
    .filter((file) => (!workspaceOnly || file.startsWith("workspace")) && file.endsWith(".rs") && !/tests/.test(file) && !HOST_STATUS_FILES.test(file)).sort();
  for (const file of files) {
    const src = readFileSync(base + file, "utf8");
    const code = workspaceOnly ? src : src.split("#[cfg(test)]\nmod")[0];
    code.split("\n").forEach((line, i) => {
      if (line.trim().startsWith("//")) return;
      for (const [, text] of line.matchAll(/"((?:[^"\\]|\\.)*[\u4e00-\u9fff](?:[^"\\]|\\.)*)"/g)) {
        if (HOST_STATUS.has(text)) continue;
        const sample = text.replace(/\{[^{}]*\}/g, "X9");
        if (!found.has(sample)) found.set(sample, `${file}:${i + 1}`);
      }
    });
  }
  return found;
}
