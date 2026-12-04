import { notificationPreview } from "./notification-preview.ts";
export { showDesktopNotification } from "./desktop-notification.ts";

/** 只在完整活动结束后通知, 工具调用和重试不单独触发 */
export function createCompletionTracker() {
  let active = false;
  let outcome: string | undefined;
  let question = "";
  let reply = "";
  return {
    start(prompt = "") { active = true; outcome = undefined; question = prompt; reply = ""; },
    resume() {
      if (!active) { active = true; outcome = undefined; question = "本轮任务"; reply = ""; }
    },
    message(role: string, stopReason?: string, text = "") {
      if (active && role === "assistant") { outcome = stopReason; reply = text; }
    },
    preview() { return notificationPreview(question, reply); },
    settle(aborted = false) {
      const notify = active && !aborted && outcome !== undefined && outcome !== "error" && outcome !== "aborted";
      active = false;
      outcome = undefined;
      question = "";
      reply = "";
      return notify;
    },
    reset() { active = false; outcome = undefined; question = ""; reply = ""; },
  };
}

