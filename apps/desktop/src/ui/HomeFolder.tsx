/* 建好以后挂在这台电脑旁边的小文件夹，点阵和连线台上拼出来的那个是同一份。 */
import { FOLDER_COLS, FOLDER_DOTS, FOLDER_ROWS } from "./pixelFolder";

/** 同一行里相邻的同色格子并成一条，少画几百个方块 */
const RUNS = FOLDER_DOTS.reduce<Array<{ x: number; y: number; w: number; color: string }>>((runs, dot) => {
  const last = runs[runs.length - 1];
  if (last && last.y === dot.y && last.color === dot.color && last.x + last.w === dot.x) last.w += 1;
  else runs.push({ x: dot.x, y: dot.y, w: 1, color: dot.color });
  return runs;
}, []);

export function HomeFolder({ p = 2 }: { p?: number }) {
  return (
    <svg className="pix" width={FOLDER_COLS * p} height={FOLDER_ROWS * p} viewBox={`0 0 ${FOLDER_COLS} ${FOLDER_ROWS}`} shapeRendering="crispEdges" aria-hidden="true">
      {RUNS.map((run) => <rect key={`${run.x}-${run.y}`} x={run.x} y={run.y} width={run.w} height="1" fill={run.color} />)}
    </svg>
  );
}
