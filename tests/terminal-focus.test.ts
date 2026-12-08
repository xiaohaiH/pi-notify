import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { createTerminalFocusTracker } from "../src/terminal-focus.ts";

function fixture() {
  const input = Object.assign(new EventEmitter(), { isTTY: true });
  const received: unknown[] = [];
  // 模拟宿主先处理原始数据并消费焦点事件, 不影响旁路观察
  input.on("data", data => { received.push(data); return { consume: true }; });
  const focus = createTerminalFocusTracker({ isTTY: true, write: (() => true) as NodeJS.WriteStream["write"] }, input);
  focus.start({ mode: "tui" } as ExtensionContext);
  return { focus, received, send: (data: string | Buffer) => input.emit("data", data) };
}

test("宿主先消费事件时仍能观察, 不改变原始数据", () => {
  const f = fixture();
  f.send("\x1b[I");
  assert.equal(f.focus.isFocused(), true);
  f.send("\x1b[O");
  assert.deepEqual(f.focus.status(), { listening: true, focused: false, reports: 2 });
  assert.deepEqual(f.received, ["\x1b[I", "\x1b[O"]);
  f.focus.stop();
});

test("分段和合并的 Buffer 输入保留事件顺序", () => {
  const f = fixture();
  for (const part of ["\x1b", "[", "I"]) f.send(Buffer.from(part));
  assert.equal(f.focus.isFocused(), true);
  f.send(Buffer.from("abc\x1b[O\x1b[I\x1b[Oxyz"));
  assert.deepEqual(f.focus.status(), { listening: true, focused: false, reports: 4 });
  f.focus.stop();
});

test("忽略粘贴中的伪造焦点报告, 支持分段粘贴边界", () => {
  const f = fixture();
  for (const part of ["\x1b[2", "00~\x1b[I\x1b[O", "a".repeat(100000), "\x1b[20", "1~"]) f.send(part);
  assert.deepEqual(f.focus.status(), { listening: true, focused: undefined, reports: 0 });
  f.send("\x1b[I");
  assert.equal(f.focus.isFocused(), true);
  f.focus.stop();
});

test("非 TTY 输入不启用监听", () => {
  const input = Object.assign(new EventEmitter(), { isTTY: false });
  const focus = createTerminalFocusTracker({ isTTY: true, write: (() => { throw new Error("不应输出"); }) as NodeJS.WriteStream["write"] }, input);
  focus.start({ mode: "tui" } as ExtensionContext);
  assert.equal(input.listenerCount("data"), 0);
  assert.deepEqual(focus.status(), { listening: false, focused: undefined, reports: 0 });
});
