import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createCompletionTracker, showDesktopNotification } from "./completion.ts";
import { notificationPreview } from "./notification-preview.ts";
import { createTerminalFocusTracker } from "./terminal-focus.ts";

/** 桌面提醒与运行模式无关; TG 消息由 TelePi 宿主独立发送 */
export function registerNotifyExtension(pi: ExtensionAPI, notify = showDesktopNotification, focus = createTerminalFocusTracker()) {
  const completion = createCompletionTracker();
  pi.on("session_start", (_event, ctx) => { focus.start(ctx); });
  pi.on("before_agent_start", event => {
    if (event.messageType === "user") completion.start(event.prompt);
    else completion.resume();
  });
  pi.on("message_end", event => {
    if (event.message.role === "assistant") {
      const text = event.message.content.filter(part => part.type === "text").map(part => part.text).join("");
      completion.message("assistant", event.message.stopReason, text);
    }
  });
  pi.on("tool_execution_start", async (event, ctx) => {
    if (event.toolName !== "ask_user" || !ctx.hasUI || ctx.signal?.aborted || focus.isFocused()) return;
    const questions = event.args?.questions;
    const question = Array.isArray(questions)
      ? questions.map(item => item && typeof item.question === "string" ? item.question : "").filter(Boolean).join("\n")
      : event.args?.question;
    if (typeof question !== "string" || !question.trim()) return;
    const preview = notificationPreview("Pi 等待你回答", question);
    try {
      await notify(preview.body, preview.title);
    } catch {
      ctx.ui.notify("问答即将开始, 但桌面通知未能送达系统", "warning");
    }
  });
  pi.on("agent_settled", async (event, ctx) => {
    const preview = completion.preview();
    if (!completion.settle(event.aborted) || focus.isFocused()) return;
    try {
      await notify(preview.body, preview.title);
    } catch {
      ctx.ui.notify("本轮任务已结束, 但桌面通知未能送达系统", "warning");
    }
  });
  pi.registerCommand("notify-status", {
    description: "查看终端焦点状态和已收到的焦点事件数, 不调用模型",
    handler: async (_args, ctx) => {
      const status = focus.status();
      const state = status.focused === undefined ? "未知" : status.focused ? "聚焦" : "失焦";
      ctx.ui.notify(`终端焦点: ${state}; 监听: ${status.listening ? "已启用" : "未启用"}; 焦点事件: ${status.reports}; 自动通知: ${status.focused === true ? "抑制" : "允许"}`, "info");
    },
  });
  pi.registerCommand("notify-demo", {
    description: "测试桌面完成通知, 不调用模型",
    handler: async (_args, ctx) => {
      try {
        await notify("这是任务完成通知测试\n仅显示提醒, 不打开或切换窗口", "本机 Pi 通知测试");
      }
      catch { ctx.ui.notify("桌面通知调用失败, 请检查系统通知权限、桌面会话及通知命令", "warning"); }
    },
  });
  pi.on("session_shutdown", () => { completion.reset(); focus.stop(); });
}

export default function notifyExtension(pi: ExtensionAPI) {
  registerNotifyExtension(pi);
}
