import assert from "node:assert/strict";
import { test } from "node:test";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerNotifyExtension } from "../src/index.ts";
import { createTerminalFocusTracker } from "../src/terminal-focus.ts";

const loaderUrl = new URL("./core/extensions/loader.js", import.meta.resolve("@earendil-works/pi-coding-agent"));
const { loadExtensions } = await import(loaderUrl.href);
const root = fileURLToPath(new URL("../", import.meta.url));

async function load() {
  const result = await loadExtensions([fileURLToPath(new URL("../src/index.ts", import.meta.url))], root);
  assert.deepEqual(result.errors, []);
  assert.equal(result.extensions.length, 1);
  return result.extensions[0];
}

test("通知独立加载, 不注册问答工具或命令", async () => {
  const extension = await load();
  assert.equal(extension.tools.size, 0);
  assert.equal(extension.commands.has("ask-user-demo"), false);
  assert.ok(extension.commands.has("notify-demo"));
  assert.ok(extension.commands.has("notify-status"));
  for (const event of ["before_agent_start", "message_end", "tool_execution_start", "agent_settled", "session_shutdown"]) {
    assert.ok(extension.handlers.has(event));
  }
});

function fixture(mode: string, fail = false, aborted = false) {
  const handlers = new Map<string, (event: any, ctx: any) => unknown>();
  const commands = new Map<string, any>();
  const calls: string[][] = [];
  const notices: string[] = [];
  const writes: string[] = [];
  const input = Object.assign(new EventEmitter(), { isTTY: true });
  const focus = createTerminalFocusTracker({ isTTY: true, write: ((data: string) => { writes.push(data); return true; }) as NodeJS.WriteStream["write"] }, input);
  registerNotifyExtension({
    on: (name: string, handler: any) => handlers.set(name, handler),
    registerCommand: (name: string, command: any) => commands.set(name, command),
  } as unknown as ExtensionAPI, async (body, title = "Pi") => {
    calls.push([title, body]);
    if (fail) throw new Error("模拟通知失败");
  }, focus);
  const ctx = { mode, hasUI: mode === "tui" || mode === "rpc", signal: aborted ? AbortSignal.abort() : new AbortController().signal, ui: {
    notify: (text: string) => notices.push(text),
    onTerminalInput: () => { throw new Error("不应依赖会被全屏渲染器拦截的监听"); },
  } };
  return { calls, notices, writes, input: (data: string | Buffer) => { input.emit("data", data); }, subscriptions: () => input.listenerCount("data"),
    status: () => commands.get("notify-status").handler("", ctx),
    demo: () => commands.get("notify-demo").handler("", ctx),
    dispatch: async (name: string, event: unknown) => { await handlers.get(name)?.(event, ctx); } };
}

for (const mode of ["tui", "rpc", "print", "json"]) {
  test(`${mode} 完成任务通知一次且演示不受模式限制`, async () => {
    const f = fixture(mode);
    await f.dispatch("before_agent_start", { messageType: "user", prompt: "测试问题" });
    await f.dispatch("message_end", { message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: "最终回复" }] } });
    await f.dispatch("agent_settled", { aborted: false });
    await f.dispatch("agent_settled", { aborted: false });
    assert.deepEqual(f.calls, [["测试问题", "最终回复"]]);
    await f.dispatch("session_shutdown", {});
    await f.demo();
    assert.equal(f.calls.length, 2);
    assert.deepEqual(f.notices, []);
  });
}

for (const mode of ["tui", "rpc"]) {
  test(`${mode} 问答开始提醒一次, 不提前报完成`, async () => {
    const f = fixture(mode);
    await f.dispatch("before_agent_start", { messageType: "user", prompt: "任务" });
    await f.dispatch("tool_execution_start", { toolCallId: "ask-1", toolName: "ask_user", args: { question: "请选择方案" } });
    assert.deepEqual(f.calls, [["Pi 等待你回答", "请选择方案"]]);
    await f.dispatch("tool_execution_update", { toolName: "ask_user" });
    await f.dispatch("tool_execution_end", { toolName: "ask_user" });
    assert.equal(f.calls.length, 1);
    await f.dispatch("message_end", { message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: "已完成" }] } });
    await f.dispatch("agent_settled", { aborted: false });
    assert.deepEqual(f.calls[1], ["任务", "已完成"]);
  });
}

test("无交互界面或已中断时不报问答提醒", async () => {
  for (const f of [fixture("print"), fixture("json"), fixture("tui", false, true)]) {
    await f.dispatch("tool_execution_start", { toolName: "ask_user", args: { question: "问题" } });
    assert.deepEqual(f.calls, []);
  }
});

test("忽略其他工具和无效问题, 问题摘要清洗并截断", async () => {
  const f = fixture("tui");
  for (const args of [undefined, {}, { question: 123 }, { question: " \n" }]) {
    await f.dispatch("tool_execution_start", { toolName: "ask_user", args });
  }
  await f.dispatch("tool_execution_start", { toolName: "bash", args: { question: "问题" } });
  assert.deepEqual(f.calls, []);
  await f.dispatch("tool_execution_start", { toolName: "ask_user", args: { question: "\u0000" + "问".repeat(60) } });
  assert.deepEqual(f.calls, [["Pi 等待你回答", "问".repeat(24) + "\n" + "问".repeat(23) + "…"]]);
});

test("一次多题调用只发一次提醒, 摘要取问题列表", async () => {
  const f = fixture("tui");
  await f.dispatch("tool_execution_start", { toolName: "ask_user", args: { questions: [
    { id: "a", question: "问题一" }, { id: "b", question: "问题二" },
  ] } });
  assert.deepEqual(f.calls, [["Pi 等待你回答", "问题一\n问题二"]]);
});

test("问答通知失败只提示, 不抛错阻止工具执行", async () => {
  const f = fixture("tui", true);
  await f.dispatch("tool_execution_start", { toolName: "ask_user", args: { question: "问题" } });
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.notices, ["问答即将开始, 但桌面通知未能送达系统"]);
});

test("通知失败只提示, 不影响任务结束或重复发送", async () => {
  const f = fixture("rpc", true);
  await f.dispatch("before_agent_start", { messageType: "user", prompt: "问题" });
  await f.dispatch("message_end", { message: { role: "assistant", stopReason: "stop", content: [] } });
  await f.dispatch("agent_settled", { aborted: false });
  await f.dispatch("agent_settled", { aborted: false });
  assert.equal(f.calls.length, 1);
  assert.equal(f.notices.length, 1);
  await f.demo();
  assert.equal(f.notices.length, 2);
});

async function complete(f: ReturnType<typeof fixture>) {
  await f.dispatch("before_agent_start", { messageType: "user", prompt: "任务" });
  await f.dispatch("message_end", { message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: "完成" }] } });
  await f.dispatch("agent_settled", { aborted: false });
}

const questionEvent = { toolName: "ask_user", args: { question: "问题" } };

test("聚焦时抑制完成和问答通知, 演示仍强制发送", async () => {
  const f = fixture("tui", true);
  await f.dispatch("session_start", {});
  assert.deepEqual(f.writes, ["\x1b[?1004h"]);
  f.input("\x1b[I");
  await complete(f);
  await f.dispatch("tool_execution_start", questionEvent);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.notices, []);
  await f.demo();
  assert.equal(f.calls.length, 1);
});

test("未知和失焦时正常通知, 被抑制的完成不延迟补发", async () => {
  const f = fixture("tui");
  await f.dispatch("session_start", {});
  assert.equal(f.input("a"), undefined);
  await complete(f);
  await f.dispatch("tool_execution_start", questionEvent);
  assert.equal(f.calls.length, 2);
  f.input("\x1b[I");
  await complete(f);
  f.input("\x1b[O");
  await f.dispatch("agent_settled", { aborted: false });
  assert.equal(f.calls.length, 2);
  await complete(f);
  await f.dispatch("tool_execution_start", questionEvent);
  assert.equal(f.calls.length, 4);
  f.input("\x1b[I");
  await complete(f);
  assert.equal(f.calls.length, 4);
});

test("启动和关闭清理焦点订阅, 重启恢复未知状态", async () => {
  const f = fixture("tui");
  await f.dispatch("session_start", {});
  f.input("\x1b[I");
  await f.dispatch("session_start", {});
  assert.equal(f.subscriptions(), 1);
  await complete(f);
  assert.equal(f.calls.length, 1);
  await f.dispatch("session_shutdown", {});
  await f.dispatch("session_shutdown", {});
  assert.equal(f.subscriptions(), 0);
  assert.deepEqual(f.writes, ["\x1b[?1004h", "\x1b[?1004l", "\x1b[?1004h", "\x1b[?1004l"]);
});

for (const mode of ["rpc", "print", "json"]) {
  test(`${mode} 不监听终端焦点或输出控制序列`, async () => {
    const f = fixture(mode);
    await f.dispatch("session_start", {});
    assert.equal(f.subscriptions(), 0);
    assert.deepEqual(f.writes, []);
    await complete(f);
    assert.equal(f.calls.length, 1);
  });
}

test("焦点诊断命令显示实际状态和事件计数", async () => {
  const f = fixture("tui");
  await f.dispatch("session_start", {});
  await f.status();
  assert.match(f.notices[0], /焦点: 未知.*事件: 0.*通知: 允许/);
  f.input("\x1b[O\x1b[I");
  await f.status();
  assert.match(f.notices[1], /焦点: 聚焦.*事件: 2.*通知: 抑制/);
  assert.deepEqual(f.calls, []);
});

test("非 TTY 输出不启用焦点监听", () => {
  const focus = createTerminalFocusTracker({ isTTY: false, write: (() => { throw new Error("不应输出"); }) as NodeJS.WriteStream["write"] });
  focus.start({ mode: "tui" } as Parameters<typeof focus.start>[0]);
  assert.equal(focus.isFocused(), false);
  focus.stop();
});
