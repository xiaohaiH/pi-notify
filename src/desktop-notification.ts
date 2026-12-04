import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

/** 使用固定程序和独立参数传递文本, 不执行拼接的 shell 命令 */
export function notificationCommand(platform: NodeJS.Platform, title: string, body: string) {
  switch (platform) {
    case "win32":
      return {
        command: "powershell.exe",
        args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", fileURLToPath(new URL("./notify-windows.ps1", import.meta.url))],
        input: JSON.stringify({ title, body }),
      };
    case "darwin":
      return {
        command: "osascript",
        args: ["-", title, body],
        input: "on run argv\n  display notification (item 2 of argv) with title (item 1 of argv)\nend run\n",
      };
    case "linux":
      return { command: "notify-send", args: ["--app-name=Pi", "--", title, body], input: "" };
    default:
      throw new Error(`当前系统不支持桌面通知: ${platform}`);
  }
}

/** 通过注入进程启动器测试各平台, 不触发真实通知 */
export function createDesktopNotifier(spawnProcess: typeof spawn = spawn, platform: NodeJS.Platform = process.platform) {
  return async (body: string, title = "Pi"): Promise<void> => {
    const request = notificationCommand(platform, title, body);
    await new Promise<void>((resolve, reject) => {
      const child = spawnProcess(request.command, request.args, {
        windowsHide: true,
        shell: false,
        stdio: ["pipe", "ignore", "ignore"],
      });
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error("桌面通知超时"));
      }, 10000);
      child.once("error", error => { clearTimeout(timer); reject(error); });
      child.once("close", code => {
        clearTimeout(timer);
        if (code === 0) resolve(); else reject(new Error("桌面通知调用失败"));
      });
      child.stdin!.on("error", () => {});
      child.stdin!.end(request.input);
    });
  };
}

export const showDesktopNotification = createDesktopNotifier();
