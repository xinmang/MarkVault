# 社区插件目录发布前审核与离线验收

`cmd/markvault-catalog` 在本地读取候选材料，使用宿主的 `plugin.ReadPackage` 验证 ZIP，核对包内清单与 SHA-256，并通过 `ValidatePageAssets` 检查各沙盒入口的静态引用。它不执行插件代码、不下载资产、不写实例数据库，也没有上传或发布命令。检查通过后仍需人工决定是否收录。

## 准备材料

在本地 `review` 目录放置 `candidates.json` 和待审核 ZIP。每次提交完整的候选快照，每个插件 ID 保留一个当前版本。以下为候选文件示例，地址和摘要均为占位值。

```json
[
  {
    "archive": "packages/example.theme-1.2.0.zip",
    "id": "example.theme",
    "version": "1.2.0",
    "url": "https://github.com/example/themes/releases/download/v1.2.0/example.theme-1.2.0.zip",
    "sha256": "0000000000000000000000000000000000000000000000000000000000000000"
  }
]
```

- `archive` 相对候选文件所在目录解析，使用 `/` 分隔。工具只打开该目录内的普通 ZIP 文件，目录结果不含本地路径。
- `id`、`version` 和 `sha256` 必须与实际包一致。摘要为原始 ZIP 字节的 64 位小写十六进制值。审核者应从独立可信的交付记录取得预期摘要。可用 `(Get-FileHash -LiteralPath ./review/packages/example.theme-1.2.0.zip -Algorithm SHA256).Hash.ToLowerInvariant()` 复核本地值。仅从收到的包计算摘要无法证明作者身份。
- 生成工具接受 `https://github.com/所有者/仓库/releases/download/标签/资产.zip`。标签为清单版本或前缀 `v` 加版本。仅接受常规 ASCII 仓库和资产名，不含凭据、端口、查询参数或片段。示例链接不会被访问。
- 宿主 ZIP 校验包括 16 MiB 归档、48 MiB 展开量、256 个成员、128 KiB 清单、入口存在、路径、重复文件、链接、宿主 API、权限及保留命名空间。候选、基线和输出各不超过 1 MiB，工具接受 1 至 100 项。

## 执行审核

下文的审核和测试命令以本地 Windows 离线环境为例，请在仓库根目录运行。若已将 Go 加入 `PATH`，可将 `.data/tools/go/bin/go.exe` 替换为 `go`。`$env:GOPROXY = 'off'` 用于禁止 Go 下载模块，需要提前缓存依赖。允许联网下载依赖时可省略这一行。

首次创建目录使用 `-initial`。没有 `-out` 时只输出审核报告。

```powershell
$env:GOPROXY = 'off'
.data/tools/go/bin/go.exe run ./cmd/markvault-catalog -input ./review/candidates.json -initial
.data/tools/go/bin/go.exe run ./cmd/markvault-catalog -input ./review/candidates.json -initial -out ./review/catalog-v1.json
```

更新时用 `-base` 指定上一次审核通过的社区目录原始数组。以下命令使用更新后的候选文件和对应的新包。

```powershell
.data/tools/go/bin/go.exe run ./cmd/markvault-catalog -input ./review/candidates.json -base ./review/catalog-v1.json -out ./review/catalog-v2.json
```

工具按 ID 排序输出 `{manifest,url,sha256,origin}` 数组。`origin` 固定为 `community`。相同输入可复现相同文件。工具拒绝覆盖已有文件，失败时返回非零退出码。请以退出码判断整批是否通过，前面条目的报告可能已打印。

- 基线与候选均检查 ID、资产 URL 和摘要重复。版本按三段数字比较，例如 `1.10.0` 高于 `1.9.0`。不接受降级、同版替换摘要、地址或清单，不接受无说明的仓库迁移和遗漏旧条目。原样保留的版本可以再次出现在新目录。
- 需要下架或迁移时，先人工核验并记录受影响的 ID、原因和批准人，再单独维护审核基线。`-initial` 不检查历史变化。
- 报告列出每项版本变化、来源、摘要、新增与移除的权限、服务端入口和生命周期声明。新增权限会提示复核，工具不会替用户授权。目录也不保存用户授权状态。

## 人工收录清单

1. 确认仓库所有者、作者授权、插件 ID 归属、许可证和第三方依赖许可。核对固定标签、源码提交、构建记录、实际 Release 资产及可信摘要的对应关系。
2. 对照包内代码检查页面、脚本、生命周期回调、后台任务与网络数据用途。逐项说明新增权限的必要性，尤其是写入、模型和外部网络权限。检查打包产物中是否意外包含私有配置或凭据。
3. 在隔离的测试实例验证首次安装、用户授权、配置兼容、停用清理、升级和回滚。确认对应依赖版本可用。工具不执行脚本，也不判定依赖在目标实例上的可用性。
4. 归档候选文件、原始 ZIP 摘要、基线、生成结果、审核人、日期和结论。发布由维护者另行操作。目录生成不赋予官方身份，也不证明远端资产可用或内容可信。

## 官方目录与自定义目录

插件市场只读取离线包和本地缓存。管理员手动刷新时，浏览器调用 `POST /api/v1/plugin-admin/catalog/refresh`。两种请求分开处理。

| 请求 | 宿主行为 |
| --- | --- |
| `{"official":true}` | 从 [编译时指定的项目地址](../plugins/catalog.go)读取 `main` 分支的 [official-catalog.json](../plugins/official-catalog.json)。只接受该仓库的固定 Release 资产，不能同时传 `url`。 |
| `{"url":"https://catalog.example.invalid/community.json"}` | 刷新自定义 HTTPS 目录。即使输入与官方相同的地址，仍按社区来源缓存。 |

刷新失败不替换旧缓存。返回的 `count` 表示这次成功更新的在线条目数，空数组只清空对应来源的缓存。相同 ID、版本和摘要的包只展示一次，按离线示例、官方目录、自定义目录的顺序取用。已安装版本保留安装时的来源，清空目录不会卸载插件。

官方快照初始为 `[]`，三个随应用分发的示例可离线安装。维护者发布官方条目前，先在项目仓库创建固定 Release 资产，核对下载内容和独立摘要，再审核目录数组并更新快照。`origin` 字段无法决定官方身份。提交到 `main` 前，本地文件不影响远端目录。

## 服务端行为及兼容范围

管理员刷新自定义 HTTPS 目录时，宿主验证完整数组、清单、固定 GitHub Release ZIP 地址以及摘要格式。同一来源内重复的 ID 与版本组合、资产地址或摘要会导致刷新失败，原缓存保持不变。外部条目即使自报 `official` 也按社区来源展示。随程序分发的可信样例保持原有身份判定。

为兼容已有目录，宿主允许同一插件的多个不同版本，也保留非语义化的固定 Release 标签。生成工具只输出匹配清单版本的标签。包含未知字段、动态 `latest` 标签、查询参数或重复条目的旧目录可能不再通过校验，需修正来源后重新刷新。刷新只读取目录，实际 ZIP 在安装时下载。宿主核对选定的 ID、版本、摘要以及规范化后的包内清单，避免展示权限与实际权限不一致。直接 Release 安装复用相同的固定地址校验。管理员可在安装表单提供从独立可信记录取得的 64 位十六进制 SHA-256，大小写均可。留空时不核对预期摘要，宿主仍会计算并记录实际摘要。

## 无外网端到端测试

以下命令沿用[执行审核](#执行审核)中的本地 Windows 离线环境。

```powershell
$env:GOPROXY = 'off'
.data/tools/go/bin/go.exe test ./cmd/markvault-catalog -count=1 -v
.data/tools/go/bin/go.exe test ./internal/server -count=1 -v -run '^TestPluginCatalog|^TestBuiltinPluginDisableAndCatalog$|^TestPluginInstallAuthorizationIsolationAndRollback$|^TestPluginNetworkTargets$'
```

`TestPluginCatalogOffline` 和 `TestPluginCatalogOfficial` 在临时 SQLite 数据库中创建管理员与普通账号。测试只替换当前实例目录客户端的 HTTP 传输层，未登记的请求直接失败。路由、请求校验、重定向策略、响应读取和安装事务按生产逻辑执行。官方目录用例同时检查仓库中的快照、来源隔离、去重和刷新失败保留缓存。

测试实际运行目录生成命令，将结果作为模拟目录响应，覆盖管理员刷新、非管理员拒绝、来源标记、刷新失败保留缓存、摘要与权限清单不符、重定向、目录安装、直接固定 Release 升级、权限增加等待授权、来源和摘要落库、无需下载的配置回滚。传输模拟不覆盖真实 DNS、公网拨号、TLS、GitHub 服务、官方在线目录部署和真实 Release 可用性。线上验收仍需独立进行。
