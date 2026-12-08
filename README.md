# @xiaohaih/pi-notify

Pi 整轮任务结束和等待问答时的跨平台桌面提醒

## 安装

支持 Windows、macOS 和 Linux, 要求已安装 Pi (`@earendil-works/pi-coding-agent`), 无需为本扩展重复安装 Pi. 通过 npm 安装的 Pi 要求 Node.js 22.19+, 这是宿主要求, 并非桌面通知功能的独立要求

当前声明兼容 Pi >=1.4.0 <2, 实际开发测试使用 Pi 1.7.0, 尚未验证 Pi 1.4.0 的兼容性

发布到 npm 后:

```sh
pi install npm:@xiaohaih/pi-notify
```

本地源码安装或隔离测试:

```sh
pi install .
# 或仅本次加载
pi -ne -e ./src/index.ts
```

安装后重新打开 Pi 或 `/reload`, 输入 `/notify-demo` 测试. 此命令不调用模型. 卸载时用 `pi list` 查看来源, 再执行 `pi remove <安装来源>`

从旧版合并问答扩展迁移时, 先更新 `@xiaohaih/pi-ask-user` 到已移除通知逻辑的版本并重新加载, 再加载本包, 避免重复提醒. 两个包互不依赖, 可分别安装

## 行为

- 监听 `agent_settled`, 不将 `agent_end`、每次工具执行或问答按钮当作整轮结束
- 监听 `tool_execution_start` 中的 `ask_user` 调用, 有交互界面且未中断时发送 "Pi 等待你回答" 提醒, 正文为问题短摘要; 不影响随后正常的完成通知
- 问答提醒无需修改 `pi-ask-user`, 两包无直接依赖; 仅按工具名及 `question` / `questions` 参数识别, 一次多题调用只提醒一次, 不覆盖 `/ask-user-demo`、自定义输入或补充说明等后续子步骤
- 问答提醒表示工具即将执行, 不保证弹窗实际显示; 后续拦截、校验失败或客户端不支持交互仍可能无法提问. 若需精确到弹窗显示或覆盖演示命令, 需问答扩展额外发出协作事件
- 中断、模型错误、没有助手回答、关闭会话时不报完成; 同轮完成不重复提醒
- TUI 中通过终端焦点事件判断当前窗口或标签页: 已知聚焦时不发送完成和问答通知, 失焦时正常通知; 被抑制的通知不会在稍后失焦时补发
- 焦点检测依赖终端支持 DECSET 1004 焦点报告; 首次收到焦点事件前、终端不支持或非 TTY 时状态未知, 保留通知以免漏提醒. 可先切到其他窗口再切回验证; 不根据键盘输入猜测焦点
- 焦点监听旁路观察原始终端输入, 不消费或修改宿主数据, 避免 Pi 全屏渲染器提前拦截焦点事件; 支持分段报告, 忽略括号粘贴内的伪造报告
- `/notify-status` 显示当前焦点状态、是否启用监听、收到的焦点事件数和自动通知策略, 不调用模型; `/notify-demo` 始终强制发送, 不受焦点状态影响; 会话关闭或 `/reload` 时清理焦点监听
- 不限制运行模式, TUI、RPC、Print / JSON 和加载了本扩展的 TelePi 均可发送桌面通知; 非 TUI 不检测终端焦点. 提醒显示在运行宿主的电脑, 不在远程客户端
- TelePi 的 TG 完成提醒由 TelePi 独立发送, `/notifications` 不控制本扩展的桌面提醒
- 标题取本轮问题, 最多 80 个 Unicode 码点; 正文取最终助手可见回复, 每行 24 个码点、最多两行, 超出加省略号
- 只请求显示系统通知, 不添加打开按钮、点击动作、窗口定位、前台切换或后台激活器; 系统自身行为由桌面环境决定
- Windows 使用 PowerShell 和系统已注册的应用 ID, 不创建快捷方式、自定义应用身份或注册项
- macOS 使用系统自带的 `osascript`, 需要允许脚本宿主发送通知
- Linux 使用 `notify-send`, 需要安装该命令 (如 Debian / Ubuntu 的 `libnotify-bin`) 并具有可访问的桌面通知服务和会话 D-Bus

系统关闭通知、勿扰模式、宿主没有交互桌面时可能不显示. API 成功不代表用户看见. 通知不代表任务结果或业务验证成功

## 安全与隐私

任务问题、问答问题和回复摘要可能出现在通知中心及锁屏, 自动化和远程任务也会触发宿主桌面提醒. 所有后端均不使用 shell 拼接命令: Windows 通过标准输入 JSON 接收文本并转义 XML, macOS 使用固定 AppleScript 从独立参数读取文本, Linux 使用独立参数及 `--` 分隔符. PowerShell 脚本保留 UTF-8 BOM, 兼容 Windows PowerShell 5.1. 执行超时为 10 秒, 命令缺失、调用失败或不支持的平台在 Pi 内提示, 不重试且不影响任务结果

SSH、容器、后台服务或未登录的宿主可能无法连接桌面通知服务, 安装扩展不等于具备交互桌面. 不自动安装系统命令或修改通知权限

## 文件

| 路径 | 职责 |
| --- | --- |
| `src/index.ts` | 生命周期事件、问答开始提醒、`/notify-demo` |
| `src/completion.ts` | 完成状态跟踪、去重 |
| `src/terminal-focus.ts` | TUI 焦点报告监听、未知状态回退和会话清理 |
| `src/desktop-notification.ts` | Windows / macOS / Linux 通知后端、进程超时 |
| `src/notification-preview.ts` | 通知标题和短摘要 |
| `src/notify-windows.ps1` | Windows Toast API |
| `tests/` | 状态、摘要、安全、BOM 和真实加载器回归测试 |

## 开发与发布

```sh
npm ci --ignore-scripts
npm run check
npm pack --dry-run
npm audit
npm publish --access public
```

包名为 `@xiaohaih/pi-notify`, 已配置公开发布. 发布前确认作用域权限; 此文档不表示已发布. 后续发布需递增版本并同步锁文件

焦点实机验证: 执行 `/reload`, 输入 `/notify-status`, 切换到其他窗口后再切回终端, 再次输入 `/notify-status`. 应显示 `聚焦` 且事件数增加; 若仍为 `未知` 或计数不增加, 则当前终端链路未报告焦点, 不能保证聚焦抑制. 随后分别在保持聚焦和任务运行中切到其他窗口的情况下测试完成通知; 不要用强制发送的 `/notify-demo` 验证抑制逻辑

自动测试不触发实际系统通知, 不代替用户桌面可见性验证. 请在目标系统的交互桌面运行 `/notify-demo` 检查实际效果. macOS / Linux 后端由模拟进程测试覆盖, 尚未进行真实桌面验证. GitHub Actions 配置覆盖 Windows / Linux 和 Node.js 22 / 24

仓库自带 `.gitignore`, 排除依赖、打包产物、覆盖率、本地历史和环境变量文件. 发布包只包含 `src/`、README 和许可证, 无额外运行时依赖

## License

MIT
