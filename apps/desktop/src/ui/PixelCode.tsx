/* 像素大字的配对码：和光晕、进度条同一套格子（4px 方点、2px 空隙）。读屏念的是原文。 */
import type { CSSProperties } from "react";
import { layoutPixelText } from "./pixelFont";

const CELL = 6;
const DOT = 4;

export function PixelCode({ value }: { value: string }) {
  const text = layoutPixelText(value);
  if (!text) return <div className="pair-code">{value}</div>;
  const width = text.cols * CELL - (CELL - DOT);
  const height = text.rows * CELL - (CELL - DOT);
  return (
    <svg className="pxcode" width={width} height={height} viewBox={`0 0 ${width} ${height}`} shapeRendering="crispEdges" fill="currentColor" role="img" aria-label={value}>
      {text.dots.map(({ x, y }) => (
        <rect key={`${x}-${y}`} x={x * CELL} y={y * CELL} width={DOT} height={DOT} style={{ "--d": x + y } as CSSProperties} />
      ))}
    </svg>
  );
}
