import { spawn } from "node:child_process";
import { launch, loadOrCreateToken, spawnServeProcess, type LaunchDeps } from "../ui/runtime.js";
import { openBrowser } from "../ui/open.js";
import { VERSION } from "../version.js";

/**
 * 더블클릭 실행 진입점(`mp start`, 11.7): 화면 서버를 뒤에서 띄우고(이미 실행 중이면 그대로) 브라우저로 연 뒤 바로 끝난다.
 * 처음 설정·결과 폴더 찾기는 서버(`mp serve`)가 한다. 주소: http://localhost:4317(사용 중이면 4318~)
 */
export async function runStart(deps: Partial<LaunchDeps> = {}): Promise<number> {
  console.log("MasterPortfolio를 시작합니다…");
  const r = await launch({
    version: VERSION, token: deps.token ?? loadOrCreateToken(),
    spawnServer: deps.spawnServer ?? (() => spawnServeProcess(process.argv[1])),
    // MP_NO_BROWSER=1: 브라우저를 열지 않음(시험·원격 실행용)
    openBrowser: deps.openBrowser ?? (process.env.MP_NO_BROWSER === "1" ? (u: string) => { console.log(`주소: ${u.replace(/\?c=.*/, "")}`); return true; } : openBrowser),
    ...deps,
  });
  if (r.code === 0) {
    console.log("브라우저에서 열었습니다. 이 창은 닫혀도 됩니다(화면의 [종료]로 끝냅니다).");
    closeMacTerminal();
  }
  return r.code;
}

/** AppleScript: 인자로 받은 tty의 터미널 창을 닫는다(실행기 셸이 끝난 뒤가 되도록 잠깐 기다림) */
export const CLOSE_TERMINAL_SCRIPT = [
  "on run argv",
  "delay 1",
  'tell application "Terminal"',
  "repeat with w in windows",
  "try",
  "if tty of selected tab of w is (item 1 of argv) then close w",
  "end try",
  "end repeat",
  "end tell",
  "end run",
];

/**
 * macOS: MasterPortfolio.command가 연 터미널 창을 성공 뒤 닫는다(MP_TERMINAL_TTY가 있을 때만).
 * osascript를 새 세션(detached)으로 띄워 그 창의 tty에 붙은 프로세스가 남지 않게 한다(닫을 때 "종료할까요?"가 뜨지 않도록).
 */
export function closeMacTerminal(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, run: typeof spawn = spawn): boolean {
  const tty = env.MP_TERMINAL_TTY;
  if (platform !== "darwin" || !tty || !/^\/dev\/ttys\d+$/.test(tty)) return false;
  try {
    const args = CLOSE_TERMINAL_SCRIPT.flatMap((l) => ["-e", l]);
    const c = run("osascript", [...args, tty], { detached: true, stdio: "ignore" });
    c.on("error", () => {});
    c.unref();
    return true;
  } catch { return false; }
}
