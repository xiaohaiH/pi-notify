import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const script = readFileSync(new URL("../src/notify-windows.ps1", import.meta.url), "utf8");

test("Windows PowerShell 5.1 中文通知脚本保留 UTF-8 BOM", () => {
  const bytes = readFileSync(new URL("../src/notify-windows.ps1", import.meta.url));
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
});

test("通知仅包含标题和摘要, 使用已有系统身份及安全文本输入", () => {
  assert.ok(script.includes("{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe"));
  assert.ok(script.includes("[Console]::In.ReadToEnd() | ConvertFrom-Json"));
  assert.ok(script.includes("SecurityElement]::Escape([string]$data.title)"));
  assert.ok(script.includes("SecurityElement]::Escape([string]$data.body)"));
  assert.ok(script.includes("<toast><visual>"));
  assert.ok(script.includes("hint-maxLines='1'"));
  assert.ok(script.includes("hint-maxLines='2'"));
  assert.ok(script.includes("$notifier.Show($toast)"));
  assert.ok(!/<actions|activationType=|launch=|arguments=|HKCU:|Add-Type|SetForegroundWindow|Start-Process|Get-CimInstance|PiAskUser/.test(script));
});

test("任务及演示通知不定位窗口, 不传入点击目标", () => {
  const index = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  const completion = readFileSync(new URL("../src/desktop-notification.ts", import.meta.url), "utf8");
  assert.ok(!/captureDesktopWindow|DesktopWindowTarget|desktopTarget/.test(index + completion));
  assert.ok(index.includes("await notify(preview.body, preview.title)"));
  assert.ok(index.includes('"本机 Pi 通知测试"'));
  assert.ok(completion.includes("JSON.stringify({ title, body })"));
});
