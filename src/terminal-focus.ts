import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

type TerminalOutput = Pick<NodeJS.WriteStream, "isTTY" | "write">;
type TerminalInput = {
  isTTY?: boolean;
  on(event: "data", listener: (data: Buffer | string) => void): unknown;
  off(event: "data", listener: (data: Buffer | string) => void): unknown;
};

const FOCUS_IN = "\x1b[I";
const FOCUS_OUT = "\x1b[O";
const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";

/** 旁路观察原始输入, 避免全屏渲染器提前消费焦点事件; 未知状态保留提醒 */
export function createTerminalFocusTracker(output: TerminalOutput = process.stdout, input: TerminalInput = process.stdin) {
  let focused: boolean | undefined;
  let listening = false;
  let pending = "";
  let pasting = false;
  let reports = 0;

  const observe = (data: Buffer | string) => {
    for (const char of data.toString()) {
      pending += char;
      const sequences = pasting ? [PASTE_END] : [FOCUS_IN, FOCUS_OUT, PASTE_START];
      while (pending && !sequences.some(sequence => sequence.startsWith(pending))) {
        pending = pending.slice(1);
      }
      if (!sequences.includes(pending)) continue;
      if (pending === PASTE_START) pasting = true;
      else if (pending === PASTE_END) pasting = false;
      else {
        focused = pending === FOCUS_IN;
        reports++;
      }
      pending = "";
    }
  };

  const stop = () => {
    if (listening) {
      input.off("data", observe);
      listening = false;
      output.write("\x1b[?1004l");
    }
    focused = undefined;
    pending = "";
    pasting = false;
    reports = 0;
  };

  return {
    start(ctx: ExtensionContext) {
      stop();
      if (ctx.mode !== "tui" || !output.isTTY || !input.isTTY) return;
      // 不改变 raw mode、不调用 resume, 不消费或修改宿主收到的数据
      input.on("data", observe);
      listening = true;
      output.write("\x1b[?1004h");
    },
    isFocused: () => focused === true,
    status: () => ({ listening, focused, reports }),
    stop,
  };
}
