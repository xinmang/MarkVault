# 服务端脚本插件生命周期

插件包的安装属于实例管理操作。启用、配置、授权和运行会话按账号隔离。本文描述 `api` 为 `1.0.0` 或 `^1.0.0` 时的可选扩展，类型见 `src/plugins/sdk/index.ts`。

## 安装和升级预检

在 `manifest.json` 中显式选择需要的回调。下面是一份最小清单。

```json
{
  "id": "example.counter",
  "version": "1.1.0",
  "api": "^1.0.0",
  "name": "计数示例",
  "author": "示例作者",
  "server": "server.js",
  "lifecycle": ["install", "upgrade"],
  "permissions": ["storage.write"],
  "contributes": [{ "kind": "tool", "id": "read", "title": "读取本次会话计数" }]
}
```

`lifecycle` 仅接受不重复的 `install` 和 `upgrade`。非空时必须提供包内 `.js` 入口。省略或空数组沿用旧行为。宿主不会为了发现回调而导入旧包，也不会仅因入口恰好有同名导出而执行它。

| 管理操作 | 新包需要声明的导出 | `event.previousVersion` |
| --- | --- | --- |
| 首次安装或卸载后重装 | `install(sdk, event)` | `null` |
| 通过安装入口替换现有版本，包括换到较低版本 | `upgrade(sdk, event)` | 正在使用的版本字符串 |
| 管理员显式回滚到上一版 | 不触发回调 | 不适用 |

只调用本次操作对应的导出。事件还包括插件 `id` 和目标 `version`。回调可以同步返回或返回 Promise，成功时返回值会被忽略。拒绝变更时应抛出异常。宿主不会向客户端转发脚本异常正文。

```js
export function install(sdk, event) {
  if (event.previousVersion !== null) throw new Error('首次安装不应有旧版本')
}

export function upgrade(sdk, event) {
  if (!event.previousVersion.startsWith('1.')) throw new Error('不支持从该版本直接升级')
}
```

- ZIP、固定 GitHub Release 和目录安装共用存储入口。宿主先验证所有页面引用，再运行脚本回调。只有管理员通过原有身份、包和来源检查后才会进入预检。预检在独立的无系统权限 Worker 内导入新入口，模块顶层代码也会执行，请把初始化放进 `activate`。预检不调用 `activate`。
- 预检 SDK 仅提供 `onDispose(fn)`。不提供用户身份、配置、存储、网络、模型、业务接口、SQL、任务注册或依赖安装能力。不要在回调中执行包管理器脚本或迁移。预检失败、等待配额超时、缺少声明的函数或对应运行时不可用都会拒绝本次安装。未声明当前操作回调时，无 Deno 仍可安装，脚本执行沿用原有不可用状态。
- 预检在事务外运行，包含进程槽等待的总时限为 10 秒。回调成功后宿主在事务内复查安装版本、代次和目标版本摘要，再执行依赖检查、配置快照、新 Schema 校验、授权收缩和版本切换。并发请求或重试可能多次执行预检，成功返回不保证最终提交。
- 预检或事务失败不会由本次安装切换版本、写入新包或停止旧会话。已提交后才撤销旧会话及依赖它的会话。新增权限仍需重新授权。显式回滚沿用原配置快照与授权校验，不恢复历史授权、启用状态或插件私有存储。新版本在后续按需激活时发生故障只会标记运行失败，不会自动切换所有账号的版本。

## 可停止的周期任务

在上述 `server.js` 中再导出 `activate`。用户授权启用后，首次调用插件或启动依赖它的插件才会建立会话。

```js
export function activate(sdk) {
  let count = 0
  const stop = sdk.every(10_000, async (signal) => {
    const config = await sdk.config()
    if (signal.aborted || config.paused) return
    await sdk.storage.set('count', ++count)
  })
  sdk.onDispose(() => { count = 0 })
  return {
    invoke() { return count },
    dispose() { stop() }
  }
}
```

- `sdk.every(intervalMs, callback)` 仅可在持久会话的 `activate` 期间注册。每次激活最多注册 4 个，间隔为 1,000 至 86,400,000 的整数毫秒。激活完成后再等一个间隔才执行首轮。每轮返回的 Promise 结束后才计下一轮，单个任务不重叠。不同任务与前台调用可能交错，应等待本轮所有异步工作完成。
- 返回的 `stop()` 可重复调用，会中止 `AbortSignal` 并阻止后续调度。运行中的代码需主动检查信号。停止不会撤回已提交的写入，也不会单独强杀某个回调。仍未返回的本轮受 30 秒时限约束。
- 后台只允许 `config()`、`storage.get` 和 `storage.set`。读写分别要求 `storage.read` 和 `storage.write`，每次由宿主复查账号、插件状态和代次，写事务中再次核对。键为 1 至 128 字节，单值最多 64 KiB，账号与插件组合的存储值总量最多 1 MiB。任务不继承调用方的确认、API Key、业务、网络或模型能力。
- 有活动任务的会话从启动就绪起，所有后台 RPC 共享每分钟 100 次的固定窗口，包括被拒绝的请求。未注册任务的旧会话和激活阶段不受这项新增额度影响。后台活动不会延长账号的五分钟空闲期限。间隔过长时可能在首轮前就被回收。
- 单轮异常、超时或后台超额会终止该插件会话，也可能中断同一会话的前台请求。宿主清理反向依赖并释放不再被其他调用者使用的依赖。下一次有效请求可按需重试，不会无限自动重启。
- 停用、撤权、配置变更、成功切换版本、卸载、空闲回收或服务关闭会结束对应会话。正常关闭时先中止任务，再执行实例 `dispose()` 和按注册逆序执行的 `onDispose`。单个清理抛错仍尝试后续清理。会话关闭给脚本约 1 秒，超时强制终止进程。崩溃、强制终止和请求超时不保证执行清理。预检的清理计入预检总时限。

## 资源与验证边界

服务启动时探测 Deno 的版本，最多等待 10 秒。运行时沿用 Deno 2.9.8、无系统权限 Worker、禁止额外 Worker、全实例 8 个进程槽、每账号与插件组合最多 2 个进程、128 MiB V8 老生代限制和原有消息大小限制。预检和会话共用配额。普通调用 30 秒，模型等调用仍使用原有总时限。V8 限制不等于进程总内存上限。周期任务和前台代码共享 Worker，调度器的限额针对 SDK 注册的任务，不计量脚本自行创建的每个计时器，也不提供操作系统级 CPU 限额。

周期任务随会话存在，无持久队列、离线补跑或启动时全量唤醒。服务重启后按数据库中的当前版本和授权按需重新激活。需要跨会话保存进度时，应使用已授权的插件存储并保证重复执行安全。

账号连续五分钟没有前台调用时，宿主回收会话并移除账号索引。最后一个使用该宿主的登录注销时也会清理，另一个有效登录或独立 API Key 仍在使用时会保留。进程正常退出按依赖逆序关闭会话。宿主异常退出导致标准输入管道关闭时，Deno 会终止 Worker，此时不能依赖 `dispose` 保存数据。

本地 Windows 定向验证命令如下。测试需要实际 Deno，未安装时相关用例可能跳过。不要加 `-short`，它会跳过约 31 秒的死循环任务测试。

```powershell
$env:GOPROXY = 'off'
$env:MARKVAULT_DENO_PATH = (Resolve-Path .data/tools/deno/deno.exe).Path
.data/tools/go/bin/go.exe test ./internal/plugin ./internal/server -count=1 -v -run 'Test(RuntimeIsolation|Session|Hook|SharedContracts|Plugin(Idle|Hook|Session|Install|Task|Removed|Rollback|Change|Tool))'
node_modules/.bin/vitest.cmd run tests/plugin-contract.test.ts
```

这些用例覆盖共享契约、真实沙盒、启动取消、周期调度与停止、清理异常、任务超时与崩溃回收、旧包兼容、离线 ZIP 和内置目录、并发代次、失败升级、成功切换和手动回滚。空闲回收使用 Go 虚拟时间测试。长时间负载与操作系统资源限额需另行验证。

### 完整服务重启

设置 `MARKVAULT_DENO_PATH` 为绝对路径后，运行以下命令。脚本只使用 Python 标准库，自动选择回环端口和临时目录，启动两次服务，复用临时数据库和实例密钥。

```powershell
.data/tools/go/bin/go.exe build -o .data/markvault-runtime-test.exe ./cmd/markvault
python scripts/test-plugin-runtime.py --executable .data/markvault-runtime-test.exe
```

脚本注册临时管理员，从离线目录安装 `examples.echo`，验证授权、确认凭证只能使用一次、真实 Worker 回显与私有存储。重启后核对版本、配置、授权、摘要和数据，确认再次调用会建立新会话，停用后工具消失。Windows 强制结束测试进程，Linux 使用 SIGTERM。镜像工作流中的 `--url` 模式只执行单次安装、调用和停用，必须提供全新可丢弃的本地实例。
