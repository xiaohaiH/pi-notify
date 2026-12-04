import assert from "node:assert/strict";
import { test } from "node:test";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { spawn } from "node:child_process";
import { createDesktopNotifier, notificationCommand } from "../src/desktop-notification.ts";

const title = '-标题 " $(touch /tmp/unsafe)';
const body = '正文\n`命令` " \\ & <文本>';

for (const platform of ["win32", "darwin", "linux"] as const) {
  test(`${platform} 使用独立参数或标准输入传递原始文本`, async () => {
    const request = notificationCommand(platform, title, body);
    if (platform === "win32") {
      assert.equal(request.command, "powershell.exe");
      assert.deepEqual(JSON.parse(request.input), { title, body });
      assert.ok(!request.args.includes(title));
    } else {
      assert.equal(request.command, platform === "darwin" ? "osascript" : "notify-send");
      assert.deepEqual(request.args.slice(-2), [title, body]);
      if (platform === "darwin") {
        assert.equal(request.args[0], "-");
        assert.ok(!request.input.includes(title));
        assert.ok(request.input.includes("on run argv"));
      } else assert.equal(request.args.at(-3), "--");
    }
    let input = "";
    const fakeSpawn = ((command: string, args: string[], options: any) => {
      assert.equal(command, request.command);
      assert.deepEqual(args, request.args);
      assert.equal(options.shell, false);
      const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), kill: () => true });
      child.stdin.on("data", chunk => { input += chunk.toString(); });
      queueMicrotask(() => child.emit("close", 0));
      return child;
    }) as unknown as typeof spawn;
    await createDesktopNotifier(fakeSpawn, platform)(body, title);
    assert.equal(input, request.input);
  });
}

for (const outcome of ["error", "close", "timeout"] as const) {
  test(`子进程 ${outcome} 不误报成功`, async context => {
    if (outcome === "timeout") context.mock.timers.enable({ apis: ["setTimeout"] });
    let killed = false;
    const fakeSpawn = (() => {
      const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), kill: () => { killed = true; return true; } });
      if (outcome !== "timeout") queueMicrotask(() => {
        if (outcome === "error") child.emit("error", new Error("ENOENT"));
        else child.emit("close", 1);
      });
      return child;
    }) as unknown as typeof spawn;
    const promise = createDesktopNotifier(fakeSpawn, "linux")(body, title);
    const rejected = assert.rejects(promise, outcome === "error" ? /ENOENT/ : outcome === "timeout" ? /超时/ : /调用失败/);
    if (outcome === "timeout") context.mock.timers.tick(10000);
    await rejected;
    assert.equal(killed, outcome === "timeout");
  });
}

test("不支持的平台明确报错", async () => {
  await assert.rejects(createDesktopNotifier(undefined, "freebsd")(body), /不支持/);
});
