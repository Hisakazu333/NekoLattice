/* 原型的 ic()、pix()、spin()、thumb()、folder()、art() 对应的 React 版本，画出来的标记和类名一模一样。
   图形数据都是 iconData.ts / artwork.ts 里写死的静态 SVG，没有拼接外部输入。 */
import type { CSSProperties } from "react";
import { ICONS, PIX, type IconName } from "./iconData";
import { DEFS, SPRITE } from "./artwork";

export type { IconName };

export function Ic({ name, size, className }: { name: IconName; size?: "sm" | "xs"; className?: string }) {
  return (
    <svg
      className={["i", size, className].filter(Boolean).join(" ")}
      viewBox="0 0 24 24"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: ICONS[name] }}
    />
  );
}

/** 7×7 点阵图标；p 是每格像素数：2 → 14px，3 → 21px，4 → 28px。 */
export function Pix({ name, p = 3 }: { name: string; p?: number }) {
  const rows = PIX[name]?.split(" ");
  if (!rows) return <Ic name={name as IconName} />;
  const s = p * 7;
  return (
    <svg className="pix" width={s} height={s} viewBox={`0 0 ${s} ${s}`} shapeRendering="crispEdges" fill="currentColor" aria-hidden="true">
      {rows.flatMap((row, y) => [...row].map((c, x) => (c === "1"
        ? <rect key={`${x}-${y}`} x={x * p} y={y * p} width={p} height={p} style={{ "--d": x + y } as CSSProperties} />
        : null)))}
    </svg>
  );
}

const SPIN = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]];

export function Spinner() {
  return (
    <svg className="spinner" viewBox="0 0 12 12" shapeRendering="crispEdges" fill="currentColor" aria-hidden="true">
      {SPIN.map(([x, y], i) => <rect key={i} x={x * 4} y={y * 4} width="4" height="4" style={{ animationDelay: `${(i - 8) * 100}ms` }} />)}
    </svg>
  );
}

export function extOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name);
  return m ? m[1].toUpperCase().slice(0, 4) : "";
}

export function Thumb({ name, size, group }: { name: string; size?: "sm" | "xs"; group?: boolean }) {
  if (group) return <FolderIc />;
  return <span className={size ? `thumb ${size}` : "thumb"} data-ext={extOf(name)} aria-hidden="true" />;
}

export function FolderTile() {
  return <span className="folder-tile" aria-hidden="true"><svg viewBox="0 0 24 20"><use href="#art-folder" /></svg></span>;
}

export function FolderIc() {
  return <svg className="folder-ic" viewBox="0 0 24 20" aria-hidden="true"><use href="#art-folder" /></svg>;
}

export type ArtId = "art-laptop-pro" | "art-laptop-air" | "art-tower" | "art-monitor" | "art-nas";

export function Art({ id, className = "art" }: { id: ArtId; className?: string }) {
  return <svg className={className} viewBox="0 0 240 160" aria-hidden="true"><use href={`#${id}`} /></svg>;
}

export function AppIcon() {
  return <svg className="app-icon" viewBox="0 0 64 64" aria-hidden="true"><use href="#art-appicon" /></svg>;
}

/** 进度环：p 取 0–100。 */
export function Ring({ p }: { p: number }) {
  return <i className="ring" style={{ "--p": Math.round(p) } as CSSProperties} aria-hidden="true" />;
}

/** 渐变和插画只挂一次，页面里的 <use href="#art-…"> 都引用这里。
    要放在 .window 外面：.window 是网格，多一个子元素就会占掉侧栏那一格。 */
export function ArtSprite() {
  return (
    <div style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }} aria-hidden="true">
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: DEFS }} />
      <div dangerouslySetInnerHTML={{ __html: SPRITE }} />
    </div>
  );
}

/** radius 不给时用 CSS 默认的 23%（原型的欢迎页、关于页大图标就是这样）。 */
export function LogoMark({ size = 20, radius }: { size?: number; radius?: number }) {
  const style = radius === undefined ? { "--s": `${size}px` } : { "--s": `${size}px`, borderRadius: radius };
  return <span className="logo-mark" style={style as CSSProperties} aria-hidden="true" />;
}
