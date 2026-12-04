import assert from "node:assert/strict";
import { test } from "node:test";
import { createCompletionTracker } from "../src/completion.ts";
import { notificationPreview } from "../src/notification-preview.ts";

test("整轮任务结束只产生一次通知", () => {
  const state = createCompletionTracker();
  assert.equal(state.settle(), false);
  state.start();
  state.message("assistant", "toolUse");
  state.message("assistant", "stop");
  assert.equal(state.settle(), true);
  assert.equal(state.settle(), false);
});

test("失败、中断、无助手输出和关闭会话不报完成", () => {
  const state = createCompletionTracker();
  for (const reason of ["error", "aborted", undefined]) {
    state.start(); state.message("assistant", reason);
    assert.equal(state.settle(), false);
  }
  state.start(); state.message("assistant", "stop");
  assert.equal(state.settle(true), false);
  state.start(); state.message("assistant", "stop"); state.reset();
  assert.equal(state.settle(), false);
});

test("后续任务重新计数, 恢复后的最终回答可以通知", () => {
  const state = createCompletionTracker();
  state.start(); state.message("assistant", "error"); state.message("assistant", "stop");
  assert.equal(state.settle(), true);
  state.start(); state.message("user");
  assert.equal(state.settle(), false);
  state.start(); state.message("assistant", "stop");
  assert.equal(state.settle(), true);
});

test("通知使用本轮问题和最终回复, 不采用工具调用前的文字", () => {
  const state = createCompletionTracker();
  state.start("请检查这个问题");
  state.message("assistant", "toolUse", "我先检查");
  state.resume();
  state.message("assistant", "stop", "已完成检查\n没有发现问题\n更多细节");
  assert.deepEqual(state.preview(), { title: "请检查这个问题", body: "已完成检查\n没有发现问题…" });
  assert.equal(state.settle(), true);
});

test("摘要最多两行, 超过预算加省略号", () => {
  for (const text of ["一".repeat(49), "第一行\n第二行\n第三行", "😀".repeat(49)]) {
    const preview = notificationPreview("用户问题", text);
    assert.ok(preview.body.endsWith("…"));
    assert.ok(preview.body.split("\n").length <= 2);
    assert.ok(preview.body.split("\n").every(line => Array.from(line).length <= 24));
    assert.ok(!preview.body.includes("�"));
  }
});

test("刚好两行不添加省略号, 空白和控制字符不占行", () => {
  assert.deepEqual(notificationPreview("问题\r\n换行", "\n第一行\n\n第二行\n"), { title: "问题 换行", body: "第一行\n第二行" });
  assert.equal(notificationPreview("问题", "一".repeat(48)).body.endsWith("…"), false);
  assert.equal(notificationPreview("问题", "\u0000内容").body, "内容");
});

test("长问题截断, 空问题或回复有明确兜底", () => {
  assert.equal(Array.from(notificationPreview("问".repeat(100), "回复").title).length, 80);
  assert.deepEqual(notificationPreview("", ""), { title: "本轮任务", body: "本轮无文字回复" });
});
