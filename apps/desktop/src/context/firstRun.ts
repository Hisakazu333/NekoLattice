/* 第一次打开应用：引导了结没有，以及启动时能不能自动打开收件。这里没有界面，方便单独测试。 */
const SETTLED_KEY = "nekolattice.guide";
const listeners = new Set<() => void>();
/** 存不下时只在这次运行里算数 */
let settledNow = false;

/** 引导已经了结：配对过，或者用户选了跳过。之后启动不再自动停在引导页。 */
export function guideSettled(): boolean {
  if (settledNow) return true;
  try { return localStorage.getItem(SETTLED_KEY) === "1"; } catch { return false; }
}

export function settleGuide() {
  if (guideSettled()) return;
  settledNow = true;
  try { localStorage.setItem(SETTLED_KEY, "1"); } catch { /* 下次启动再看一次真实状态 */ }
  listeners.forEach((run) => run());
}

export function onGuideSettled(run: () => void) {
  listeners.add(run);
  return () => { listeners.delete(run); };
}

/** 打开收件会顺手把文件夹建好。第一次打开、引导还没了结时不抢着做，留给用户在引导里自己建、自己开；
    跳过引导或配对过以后，照常自动打开。 */
export function waitsForGuide(noFolderAtLaunch: boolean, settled: boolean): boolean {
  return noFolderAtLaunch && !settled;
}
