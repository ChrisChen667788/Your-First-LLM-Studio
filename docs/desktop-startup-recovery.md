# 本地预览版的首次启动与故障复查

启动等待期间，应用最多用约 45 秒反复检查当前构建的专用地址。单次请求限时 2 秒。新服务连续两次返回 HTTP 200 且子进程仍然存活时，才会打开工作台。收到重定向、连接中断、服务暂时返回 503 时重新检查，不跟随新的地址。进程已经退出则尽快结束等待。端口由其他程序占用时应用不会自动关闭它，也不会擅自改到另一个端口。

## 遇到启动失败

1. 若提示端口被占用，保存旧窗口中的任务，退出确认属于自己的旧预览版，然后重试。磁盘离线或数据文件夹不可写时，先重新连接磁盘或修复写入权限。
2. 选择「在访达中查看」。默认启动记录位于 `~/Library/Application Support/First LLM Studio Preview/observability`。当数据目录可写时，最近一次失败写入 `desktop-startup-failure.json`，最近一次成功写入 `desktop-startup-ready.json`。成功重试不会覆盖失败记录。若系统在启动器运行前就阻止执行，或文件夹无法写入，可能没有这两份记录。
3. 比较阶段、等待耗时、探测次数和退出码。不要公开完整的 `desktop-server.log` 或个人数据目录。两个摘要不包含工作路径、用户标识、环境变量、提示词或原始异常。

| 阶段 | 如何复核 |
|---|---|
| `port`、`previous` | 确认没有其他程序占用端口或旧预览版仍在运行 |
| `log`、`pid` | 检查数据盘空间、目录权限及文件是否可写 |
| `spawn` | 查看 `spawnError`，重新核对安装副本和签名 |
| `child-exit` | 查看 `childExit` 或 `childSignal`，不要直接归因于端口占用 |
| `timeout` | 查看 `firstHttpMs` 和 `lastHttp`，区分始终无响应与有响应但未就绪 |
| `ready`、`attached` | 本次分别为新启动或接入同一服务，仍需确认实际工作台能打开 |

`-1` 表示未取得对应时间或退出码。HTTP 码 `0` 表示最后一次检查没有收到有效 HTTP 状态。记录只保存在本机。

## 开发与复测

在 macOS 使用 Node 22 和 Xcode 命令行工具。先执行行为测试，再对同一个 DMG 的独立副本进行验证。

```sh
node_modules/.bin/tsx --test tests/desktop-startup.test.ts tests/desktop-preview-install.test.ts tests/desktop-cache.test.ts
FIRST_LLM_DESKTOP_VERIFY_PORT=3569 bash scripts/test-desktop-install.sh "/path/to/local-preview.dmg"
```

脚本将镜像只读挂载至独立目录，再将应用复制到临时可写的 Applications 目录。服务使用单独的 HOME 和数据目录。测试核对运行前后签名与 17 个路由。退出时先在 `output/desktop-checks/install-*/summary.json` 保存本次结果，再清理本次副本。可用 `FIRST_LLM_DESKTOP_REPORT_DIR` 指定其他输出目录。每次检查独立存档。摘要只保留构建号、镜像 SHA-256、阶段、时间、端口、返回码、路由成功数及已知错误类型。核对其他机器上的复测时，先比对完整摘要值和构建号。

[早期安装记录](./continuation-50-r31-r80-2026-12-27.md)中，首个失败副本通过了复制和初次签名检查，服务日志未保留。用受控服务依次返回 200、503、200、200，提交 `712c89f` 的启动器在第二次探测后退出 18，修复后能等到连续的成功响应。这个用例证明存在一个可复现的失败分支，原始故障是否由同一分支导致仍无法追溯。命令行无窗口测试也不能替代其他设备上的双击首装、系统许可与公证验收。
