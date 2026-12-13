# MarkVault 插件开发与部署

内置插件随应用编译，开发步骤见[新增内置插件](#新增内置插件)。第三方插件使用独立的 `manifest.json` 和 ZIP 包，契约见 `shared/plugin-manifest.schema.json`。后端宿主在 `internal/plugin/`，前端宿主在 `src/plugins/`。完整实施目标见 `plugin-system-plan.md`。

## 使用

内置功能（界面主题、页面版式、布局视图、动效、助手、连接、统计等）已整合到设置页，在各自的分区里直接开关和调整，不再出现在插件页面。它们在后端仍登记为内置插件（`markvault.*`），接口与数据不变；旧的内置插件详情链接 `/plugins/markvault.*` 会转到设置页对应的分区或条目。`/plugins` 是自定义插件页，只管理另外安装的第三方插件，入口在「设置 → 自定义插件」，页头和手机底部导航不再有插件按钮。

在「设置 → 自定义插件」或直接打开 /plugins。管理员通过离线市场、固定 GitHub Release 资产或 ZIP 安装；安装本身不启用插件。用户进入详情，勾选权限后启用。新增权限的版本更新进入等待授权状态；更新前检查所有已有用户配置，失败时保留当前版本。详情支持回滚、实例停用、卸载和单独清除本人数据。

/plugins?safe=1 跳过当前页面的可选插件，可用于恢复管理。旧主题、配色、海洋设置保持原语义；插件停用只限制生效，不删除旧偏好，重新启用后恢复。浏览器本地配色及海洋选择不会改为账号同步。匿名分享不加载第三方脚本。

## 内置功能与设置

设置页分为界面外观（界面与配色、布局视图、动画与背景、浏览增强）、助手与连接（助手与模型、API 与外部访问、MCP 与图片存储）、统计与扩展几组。每个分区列出归属它的内置功能：一项一个开关，开关立即生效，带选项的功能开启后可展开设置；开关已表达开与关，只有开着却没在运行或被管理员停用时才另外显示状态。界面主题和页面版式由各自的选择器切换，不单独列出开关。图床要先填写配置并授权才能开启，启停在它自己的设置面板里。开着却不会生效的组合在条目里直接说明，例如光标效果只在 VibeHub 主题下生效。管理员可在「设置 → 自定义插件 → 全实例功能开关」对内置功能做全实例停用。旧 experimental 设置链接转到浏览增强，snapshot 转到数据管理。

海洋背景、动效、标签热度、网址隐私、悬浮卡片和模型供应商的设置直接嵌入对应功能的条目。插件启停立即同步；启用后可展开，停用后收起并卸载配置区。海洋与增强选项沿用页面的保存/放弃流程，模型面板使用自身保存按钮；海洋的浏览器选项仍在本机即时保存。同一分区内收起或切换已展开的条目会保留草稿。实例停用和安全模式禁止快捷启用。

专用面板在首次展开时加载，直接打开设置深链接也会触发加载。若在下载完成前收起该项，表单不会在后台启动查询。面板下载或渲染出错时，提示显示在当前条目内，其他面板仍可使用。刷新重试前请先保存其他改动。

配色方案与主题切换动画也支持条目内展开。配色保存在当前浏览器，与明暗模式独立；配色插件停用或进入安全模式时显示默认色，恢复后使用原选择。根节点与页面共用实际生效的配色，切换明暗不会重新启用被停用的配色。主题切换插件只控制扩散动画，停用后仍可切换明暗。

站内助手 markvault.agent 停用后，桌面顶部和手机底部入口隐藏，直接进入聊天页会提示启用插件。图表统计 markvault.statistics 默认启用，可单独停用；停用后隐藏图表入口并停止访问统计页面及查询接口，保留历史数据和日常访问记录，重新启用即可继续查看。启停按账号隔离，管理员仍可在全实例停用。

## 新增内置插件

[plugins/builtins.json](../plugins/builtins.json) 是前后端共用的编译期登记表。`plugins/builtins.go` 嵌入并校验它，生成内置清单和启停策略。`src/plugins/builtins.ts` 从同一份数据读取分区、顺序和选择器选项。宿主不会扫描目录加载实现，修改后需重新构建。

1. **选分区和短 ID**。在已有设置分区下添加全表唯一的短 ID，填写 `name`、`kind`、`category`、`icon`。例如 `statistics` 下的 `page-speed` 对应 `markvault.page-speed`，贡献 ID 默认取短 ID，可用 `contribution` 覆盖。
2. **指定启停方式**。默认关闭用 `optIn: true`。若开关由账号偏好控制，用 `preference` 绑定唯一的 `user_preferences` 布尔列，不能同时设 `optIn: true`。新增列需另写数据库迁移、指定默认值，并补齐 `src/lib/types/preferences.types.ts` 中的相关类型。
3. **接入实现和设置**。在 `plugins/` 实现功能并接入调用处，前端组件放在 `plugins/builtin/`。普通选项在 `settings` 写宿主支持的 JSON Schema，由设置页生成表单。专用面板按短 ID 登记到 [registry.tsx](../plugins/builtin/settings/registry.tsx) 的 `panels`。只有面板自行管理启停时才设 `selfManaged: true`，如图床。
4. **补齐界面文案**。在 `src/i18n/locales/` 下的 `zh-CN` 和 `en` 两份 `plugins.json` 补 `summary.<短 ID>` 及所需选项翻译。新图标需在 `src/plugins/icons.tsx` 映射。重新构建后检查设置入口、启停和保存后的状态。

### 专用面板

每个面板提供单独的模块入口。在 `panels` 中使用固定路径的动态导入，例如 `ocean: panel(async () => (await import('./OceanPanel')).OceanPanel)`。注册表和设置页不应同步导入面板实现。组件可以从 [BuiltinPanelProps](../plugins/builtin/settings/types.ts) 中按需选取字段。

- `plugin` 提供当前配置和修订号。图床等自行保存的面板可以按新修订号重建表单。
- `preferences` 和 `appearance` 是当前设置草稿。使用全局保存栏的面板通过 `onChange` 更新字段，并在设置页的可编辑字段和保存请求中包含相应偏好。
- 宿主处理展开、收起、加载提示和错误显示。`selfManaged` 只允许用户在功能关闭时打开配置，管理员停用和安全模式仍然生效。

### 设置导航与界面主题

`src/plugins/navigation.ts` 按登记表的分区和顺序组织条目，无需另列 ID。普通条目的链接形如 `/settings/general?section=motion&plugin=markvault.motion`。`picker: true` 用于选择器里的主题和版式，只链接到分区，不另列开关。`page` 指向已有的功能页面，不会创建路由。

新增界面主题时，在 `theme` 分区参照 `ascii` 设置 `picker: true` 和 `exclusive: "interface-theme"`，并绑定自己的 `experimental_*_theme_enabled` 偏好列。`classic` 是该组唯一的 `fallback`。`src/plugins/interface-themes.ts` 从登记表提取偏好键，旧数据同时开启多个主题时优先选择后登记的可用主题。

主题样式和挂载逻辑需单独实现，预览组件登记在 [ThemePreview.tsx](../plugins/builtin/settings/ThemePreview.tsx) 的 `previews`。两种语言的 `settings.json` 都要补 `themeSettings.options.<短 ID>` 的标题和说明。已生效主题的 `settings` 表单显示在选择器下方，`settingsTitle` 指向 `plugins.json` 中的标题键。

### 内置视觉效果

[preferences.ts](../plugins/builtin/visuals/preferences.ts) 将账号偏好、设置预览、插件可用性和系统减少动态设置合并为显示状态。`useExperimentalFeatures()` 保留原有字段，旧主题开关从同一个生效主题派生。新增主题使用 `preferredTheme` 的结果，避免在页面里自行比较多个开关。

- 在 [registry.tsx](../plugins/builtin/visuals/registry.tsx) 中按生效条件挂载文档效果。使用模块级 `lazy` 及固定的导入路径，在各自的 [VisualBoundary](../src/plugins/VisualBoundary.tsx) 中渲染。边界只包裹装饰，业务页面和表单保持挂载。首次读取账号目录时先应用缓存的 CSS 外观，目录返回后再按启停状态加载脚本。公开分享页无需账号目录，安全模式跳过可选效果。
- 主题样式、玻璃磨砂参数和动效属性在首帧绘制前生效。液态玻璃和悬停卡片保留固定的上下文。玻璃图层、透镜与浮层动效按需加载，悬停预览达到延迟阈值后才加载。收藏卡视图独立加载，悬停开关不控制其渲染。
- 背景由 [background.tsx](../plugins/builtin/visuals/background.tsx) 向页面提供图层和根节点样式。海洋画布首帧绘制成功后才让页面底色透明，卸载后恢复。没有账号偏好时沿用访客浏览器的选择。第三方 `background` 插槽仍独立渲染。
- 减少动态效果时，ASCII 和海洋保留静态画面，光标、交互动效和启动动画停用。脚本下载失败时页面仍可操作，网络恢复后刷新页面可重试。定时器、监听器和动画帧由各自组件释放，异步回调里的异常需单独处理。

在一次性实例上运行 `pnpm test:plugins:browser` 可验证生产分块请求、目录等待、匿名分享、安全模式及画布失败后的恢复。相关用例见 [test-builtin-visuals-browser.mjs](../scripts/test-builtin-visuals-browser.mjs)。

## 第三方插件与打包

第三方插件使用独立清单，无需登记到 `builtins.json`。宿主判定插件来源，不接受清单自报的内置或官方身份。

- `plugins/examples/` 提供 `aurora` 设计变量主题、`notes` 沙盒页面和 `echo` 服务端工具。
- `plugins/packages/` 存放上述示例的标准 ZIP 包。
- `plugins/catalog.go` 装配离线目录和官方 HTTPS 目录来源。管理员可分别刷新官方目录和自定义目录，具体格式和审核命令见[目录发布与验收](plugin-catalog.md)。
- [sky](../plugins/examples/sky) 是额外的多文件源码示例，需自行打包，可用于验证图片、样式、背景和交互画布。

在仓库根目录校验并打包便笺示例。

    go run ./cmd/markvault-plugin validate plugins/examples/notes/manifest.json
    go run ./cmd/markvault-plugin pack plugins/examples/notes notes.zip

包根目录必须包含 manifest.json；ZIP 最多 16 MiB、256 个文件，实际解压总量最多 48 MiB。拒绝绝对路径、路径穿越、符号链接、重复及大小写冲突文件和 Windows 保留路径。包存入数据库，不向实例目录解压。不会运行包管理器脚本。若声明了生命周期回调，宿主在隔离进程中执行对应的安装或升级预检。版本不可变，同版本不同摘要会被拒绝。

清单 api 接受 1.0.0 或 ^1.0.0；依赖使用精确版本。缺失依赖显示等待状态，不自动授权依赖，依赖环在安装时拒绝。第一版不执行插件 SQL 迁移，设置使用有限 JSON Schema 子集；未知约束直接拒绝，Go 与 TypeScript 共用契约样例。

## 页面与 SDK

第三方页面可以直接编写自包含 HTML，也可以引用[同一个 ZIP 内的脚本、样式表和图片](plugin-assets.md)。打包、目录审核和安装均预检页面资源，浏览器通过单个入口获取内联后的 HTML。iframe 仅启用 allow-scripts，没有同源身份、网络、表单、弹窗或父页导航权限。SDK 消息绑定 iframe、随机通道、登录会话及插件代次。不要从插件直接读取父页面或宿主令牌。

    const value = await markvault.call('storage.get', { key: 'notes' });
    await markvault.call('storage.set', { key: 'notes', value: '我的便笺' });

可用宿主方法：config、storage.get、storage.set、business.call、network.fetch、models.call。存储单值上限 64 KiB，总量 1 MiB，按账号和插件隔离。业务方法还检查当前调用方权限；写操作必须通过确认。网络代理默认仅支持公网 HTTPS，禁止重定向和环境代理，并在连接时重新解析和校验 IP。凭据通过引用由宿主注入，不向插件返回明文。

管理页为 `/plugins/:pluginId`。运行页 `/p/:pluginId/:contributionId` 只加载指定的 `page`、`action`、`panel` 或 `background` 入口。菜单动作使用贡献 ID 跳转。缺失入口、插件不可用或处于安全模式时不加载内容。panel/action 的 slot 可为 settings、statistics、bookmark-actions、tab-group-actions、background；页面仅在贡献处挂载，停用时卸载并销毁消息桥。

`background` 默认作为全屏被动图层，不接收焦点和指针事件。打开其独立运行页后可直接与画布交互，此时不再重复创建背景 iframe。关闭动效、开启系统减少动态效果或进入安全模式会卸载被动图层。

`theme.tokens` 定义全局设计变量。`theme.scopes` 允许为 `cards`、`buttons`、`tags` 和 `navigation` 指定局部变量，宿主负责选择器和卸载清理。不接受任意主站 CSS。可参考 [sky 清单](../plugins/examples/sky/manifest.json)。

## 服务端脚本

固定 Deno 2.9.8，使用 scripts/install-deno.mjs 下载并核验官方 SHA-256：

    node scripts/install-deno.mjs
    # Linux
    export MARKVAULT_DENO_PATH="$PWD/.data/tools/deno/deno"
    # Windows PowerShell
    $env:MARKVAULT_DENO_PATH="$PWD/.data/tools/deno/deno.exe"

主 Dockerfile 内置经摘要校验的 amd64/arm64 运行时。轻量 scratch 预构建镜像不含动态链接运行时，脚本插件会显示不可用；需要脚本时使用主 Dockerfile。缺少运行时不影响核心和原生内置插件。

作者预先把依赖打包为自包含 JavaScript。导出 activate(sdk)，返回 invoke(contributionId,args) 和可选 dispose()。服务端按账号和插件按需启动 Deno 会话，复用同一进程内的 Worker，串行处理该会话的调用。账号连续 5 分钟无调用后按依赖逆序释放会话。启动超时为 10 秒，工具调用超时为 30 秒，助手与模型调用最多 100 秒。V8 老生代上限为 128 MiB，全实例最多占用 8 个进程槽位，空闲会话也占槽位。初始化失败后会释放本次启动且其他插件未使用的依赖。插件不能访问文件、环境、子进程、直接网络和包外模块。宿主 broker 在每次调用时重新检查当前状态与代次。

`lifecycle` 可声明 `install` 和 `upgrade` 回调，预检失败不会切换当前版本。`activate` 可通过 `sdk.every` 注册随会话停止的周期任务。回调参数、后台权限、资源限额与重启测试见[脚本生命周期](plugin-lifecycle.md)。

目录与详情中的 `enabled` 表示用户选择，`disabled` 表示管理员停用。对可按需启动的脚本，`status=running` 表示可用，`runtimeStatus=idle` 表示尚未启动或已经回收，`runtimeStatus=running` 表示已有存活会话。启动失败时两个状态均显示 `failed`，可以在下一次调用时重试。运行态只保存在内存中。

接口类型见 src/plugins/sdk/index.ts。模型供应商贡献 invoke 接收 operation=models 或 chat；chat 返回 {content,calls:[{name,arguments}]}。在 markvault.models 的 JSON 设置中选择 providerId（插件 ID/贡献 ID）。API 密钥通过详情的凭据接口保存，供应商通过 network.fetch 的 credential 引用使用；内置供应商保留已有设置和密钥。

## Agent、确认与 MCP

内置工具的名称和参数映射由 [plugins/tools.go](../plugins/tools.go) 维护，18 个工具通过 [Business 接口](../internal/plugin/business.go) 直接使用与 REST 相同的业务逻辑。助手策略、模型适配和 MCP 协议由应用入口装配。宿主负责认证、授权、确认和执行统计。

聊天 POST /api/v1/agent/chat 接受可选 agentId，默认 markvault.agent，第三方格式为 插件 ID/贡献 ID。插件工具以稳定哈希命名空间注册，不能覆盖内置工具；第三方工具和未获免确认批准的外部工具需要用户确认。待确认操作记录发起助手和执行工具的来源。同批确认卡片在一个事务里写入。修改插件只清理相关确认，工具及其依赖的代次会在执行时再次校验。确认或取消会消费对应凭证，后续执行失败也不能复用。

现有 Agent REST、内置工具名和 /api/mcp 保持兼容。第三方工具默认不对外开放。登录用户通过 PUT /api/v1/plugins/:id/exposure 指定 tools 和 keyIds，同时建立用户开放列表与 API Key 精确工具权限。旧 Key 的 bookmarks.* 等权限不会自动获得第三方工具。升级清空插件的开放列表，需要重新选择。

外部 MCP 在设置页的连接分区配置，支持 Streamable HTTP 和旧 HTTP/SSE、无认证、Bearer 和 X-API-Key。用户管理个人连接，管理员管理全站连接及开关。发现的工具需逐个选入助手。

个人与全站连接都支持工具变更通知和断线重连。全站连接按连接 ID 共享订阅，账号、登录和 API Key 分别记录授权来源。最后一个有效来源退出后关闭订阅。工具定义变化时刷新代次并清除免确认设置。调用使用独立会话，发现与重连不会重放写操作。保存或删除连接成功后，只取消该连接的运行请求。

默认拒绝私网，管理员可通过 MARKVAULT_PLUGIN_PRIVATE_TARGETS 填写逗号分隔的完整 HTTPS 来源逐项放行。SSE 返回的端点必须同来源，凭据不随重定向转发。OAuth、stdio、npm 直接安装不支持。

## 管理接口

全部插件管理接口仅接受登录会话。plugin-admin 额外校验现有管理员身份。

配置保存时应将读取到的 `revision` 原样传给 PUT。若页面已过期，服务端返回 409，重新获取详情后再提交。旧客户端省略 `revision` 时仍可保存。仅停用时发送 `enabled=false` 和 `revision`，省略 `config` 和 `grants` 可以保留原配置并跳过重新校验。

升级和回滚都会先为当前版本保存配置快照，并移除目标版本不再声明的权限。清空数据后处于停用状态的空配置不会阻止升级，下次启用时仍检查必填项。回滚时优先使用目标版本的快照，缺失时沿用兼容的当前配置。若不兼容，仅停用该账号的插件并提示重新配置。切回新版可以恢复新版配置，历史授权和启用状态不会自动恢复。

- GET /api/v1/plugins、GET/PUT /api/v1/plugins/:id：目录、配置、权限与启停。
- `GET /api/v1/plugins/catalog` 读取合并目录。`POST /api/v1/plugin-admin/catalog/refresh` 传入 `{"official":true}` 刷新官方目录，或传入 `{"url":"https://…"}` 刷新自定义目录。`POST .../catalog/install` 按 ID、版本与摘要安装已登记条目。
- `POST /api/v1/plugin-admin/install` 接受 `application/zip` 包或带 `url` 的 JSON 对象。固定 Release 下载可以附加 `sha256` 校验预期摘要。
- POST /api/v1/plugin-admin/:id/disable、allow、rollback、uninstall：实例维护。
- GET/PUT /api/v1/plugins/:id/credentials：列出凭据引用或保存加密凭据；secret 为空删除。
- GET /api/v1/plugins/tools、POST /api/v1/plugins/tools/call：工具清单与两步确认调用。
- GET/POST /api/v1/plugins/mcp/connections、PUT/DELETE .../:connectionId、POST .../:connectionId/refresh：连接管理。

自定义目录是 `{manifest,url,sha256}` 数组，只接受固定 Release ZIP 和摘要。管理员添加的条目始终按社区来源处理。操作记录不保存密钥、聊天内容、工具参数；调用统计增加 plugin_id、tool_source、connection_id，原统计口径不变。

## 备份与验收

停止实例或使用 SQLite 在线备份，再备份整个数据目录和实例加密密钥。插件包、版本、配置、权限、凭据及独立存储均在数据库中；业务 JSON 导出不包含这些表。恢复时必须保留实例密钥。

执行类型检查、ESLint、Vitest、前端构建、gofmt、Go 编译/vet/test、govulncheck。运行时测试需要 MARKVAULT_DENO_PATH。共享契约、安装路径、权限增加、回滚、账号隔离、HTTP/SSE 与 Deno 权限边界已有自动化回归。[验收记录](plugin-implementation-status.md)列出本地回归结果和仍需实测的交付项。

## 图床插件

内置图床插件可按截图、快照图片、封面、网站图标和自定义默认图分别选择上传。默认停用，支持 S3 / R2 / MinIO 与通用 HTTP 图床接口，上传失败保留原图。设置与边界见 [图床插件](image-hosting.md)。

## 通行密钥插件

`markvault.passkey` 默认停用，支持 WebAuthn 通行密钥绑定、登录和删除，设置嵌入「账户与语言」的关联插件条目。密码登录保留，添加和删除密钥需要验证当前密码；实例停用和个人停用都会暂停密钥登录。部署要求、注册开关及验证见 [注册控制与通行密钥](passkeys-and-registration.md)。

## 布局视图插件

「设置 → 布局视图」提供八个内置布局，均默认关闭、无需配置：

- 书签视图：画廊（`markvault.view-gallery`）、时间线（`markvault.view-timeline`）、站点分组（`markvault.view-domains`）、专注（`markvault.view-focus`）。
- 标签布局：标签云（`markvault.tag-cloud`）、标签排行（`markvault.tag-bars`）。
- 标签页组布局：看板（`markvault.tab-board`，可在列之间拖动标签页，包括拖到空分组）、折叠列表（`markvault.tab-compact`）。

启用后，对应页面的布局切换按钮会多出这一项。停用后显示默认布局，但不改写已保存的选择，重新启用即恢复。书签视图与标签布局随账号偏好同步，标签页组布局只保存在当前浏览器。安全模式和公开分享页不使用插件布局。

新增布局时，在 `plugins/builtins.json` 的 `layouts` 分区使用 `category: "layouts"`、`kind: "panel"` 和 `optIn: true`。前端按短 ID 前缀提取布局名，Go 用 `view-` 和 `tag-` 后的名称扩展账号偏好的可选值，无需另改服务端枚举或默认停用列表。

登录后的页面通过 [BuiltinView.tsx](../src/plugins/BuiltinView.tsx) 的视图插槽使用布局和版式。菜单可以直接读取清单和图标，只有实际展示视图、且当前账号的插件目录确认它正在运行时，才请求对应实现。首次读取目录期间，本地缓存只能用于预留显示区域。模块下载或渲染失败时，当前区域回退到默认内容并提示用户，不修改选择，也不自动停用插件。浏览器可能缓存加载失败的结果，恢复网络后刷新页面可重试。

登记加载器时使用固定路径的 `import()` 并返回命名导出的组件，例如 `gallery: async () => (await import('../view-gallery/BookmarkGalleryView')).BookmarkGalleryView`。不要在注册表顶部同步导入组件。布局菜单图标取自 `icon`。用 `pnpm test` 检查映射；使用生产构建和一次性本地实例运行 `pnpm test:plugins:browser` 可验证实际分块请求和失败回退，环境变量见 [CI 工作流](../.github/workflows/ci.yml)。

| 短 ID 前缀 | 选择保存位置 | 加载器接入位置 |
| --- | --- | --- |
| `view-` | 账号 `view_mode` | `plugins/builtin/layouts/registry.ts` 的 `BOOKMARK_LAYOUT_LOADERS` |
| `tag-` | 账号 `tag_layout` | 同文件的 `TAG_LAYOUT_LOADERS` |
| `tab-` | 当前浏览器 | `plugins/builtin/layouts/tab-registry.ts` 的 `TAB_LAYOUT_LOADERS` |

## 页面版式插件

页面版式在「设置 → 界面与配色 → 页面版式」里选择。与只替换页面中某一块的布局视图插件不同，版式接管整页的排布，可以不保留“左侧标签栏、右侧书签”的结构；它与界面主题、配色互不排斥，可任意搭配。九个内置版式均默认停用、无需配置：

- 首页：顶栏版式（`markvault.home-topbar`，标签收成横向标签带）、起始页版式（`markvault.home-launchpad`，居中搜索、常用标签和快捷访问）、三栏版式（`markvault.home-reader`，标签、列表、详情并排，窗口较窄时退回默认版式）、标签看板（`markvault.home-tagboard`，每个标签一列）、无限画布（`markvault.home-canvas`）。
- 标签页组：顶部分组栏（`markvault.tabs-tabbed`）、卡片墙（`markvault.tabs-wall`，标签页可在卡片之间拖动）、收纳时间线（`markvault.tabs-timeline`）、无限画布（`markvault.tabs-canvas`）。

首页和标签页组工具栏会列出站点允许的所有内置版式。首次选中时按需启用，也可以在「设置 → 界面与配色 → 页面版式」选择。多个版式可以同时启用，当前使用哪一个保存在当前浏览器。从未选择过的浏览器使用登记顺序中该页面第一个正在运行的版式。停用后回到默认版式并保留选择。三栏版式需要桌面宽度（1024px 及以上），窄屏暂时显示默认版式。安全模式下只显示默认版式。

公开分享页可在工具栏切换内置首页版式。公开接口返回全站允许使用的版式名称，访客在当前浏览器单独保存分享页选择。首次访问使用默认版式，窄屏不列出三栏版式。公开页不读取账号插件目录，切换版式也不会修改任何账号设置。

版式内的书签列表仍使用当前的书签视图（含布局视图插件），批量操作、搜索、排序和标签页拖动等功能与默认版式一致。

新增版式时，在 `plugins/builtins.json` 的 `theme` 分区用 `home-`（首页 `/`）或 `tabs-`（标签页组 `/tab`）开头的短 ID，设 `picker: true`、`optIn: true` 和对应的 `page`。仅限桌面时加 `desktopOnly: true`。`src/plugins/shells.ts` 从登记表读取版式名和桌面限制。在 `plugins/builtin/shells/registry.ts` 的 `HOME_SHELL_LOADERS` 或 `TAB_SHELL_LOADERS` 登记加载器，在 `SHELL_ICONS` 登记菜单图标，并补齐中英文文案。标签页组版式调用 `renderGroups()` 时沿用所选布局；传入自己的排列组件时，宿主不会加载被覆盖的布局。

### 无限画布模式

无限画布是页面版式的一种：内容铺在一块可以平移和缩放的平面上，标签、书签和标签页组再多也不受屏幕大小限制。首页是一张「全部标签」卡片加每个标签一张书签卡片（多标签的书签出现在多张卡片里，未加标签的单独一张）；标签页组是每个分组一张卡片，标签页仍可在卡片之间拖动。

- 开关：「设置 → 界面与配色 → 无限画布模式」里首页和标签页组各有一个开关。打开即启用对应插件并切换到画布，关闭则回到默认版式并停用插件；它与下方页面版式选择器里的「无限画布」卡片、页面工具栏的版式切换按钮是同一个状态。被全实例停用或处于安全模式时开关不可操作。
- 操作：拖动空白处平移（鼠标中键也可以），滚轮上下滚动、按住 Shift 横向滚动，按住 Ctrl / ⌘ 滚动或双指捏合缩放（10%–250%）。左下角的控件依次是缩小、当前倍率（点击回到 100%）、放大、适应全部内容、重新整理和小地图开关；右下角的小地图显示全部卡片和当前视口，点击或拖动直接跳过去。焦点在画布上时，方向键平移，`+` / `-` 缩放，`0` 适应全部内容，`1` 回到 100%。
- 排布：卡片默认按瀑布流自动排布，列数随内容多少增加而不是随窗口宽度变化，整幅画布保持接近屏幕的横向比例。拖动卡片上边缘的手柄（或聚焦手柄后按方向键）可以把卡片放到任意位置，其余卡片自动避开；「重新整理」清除全部手动位置。
- 保存：视口和手动摆放的位置按页面分别保存在当前浏览器（`markvault:canvas:home`、`markvault:canvas:tabs`），不随账号同步。
- 手机宽度下隐藏小地图和操作说明，缩放控件让出底部导航栏。

实现位于 `plugins/builtin/canvas/`：`viewport.ts` 是不依赖 DOM 的视口换算、卡片排布和状态存取，`InfiniteCanvas.tsx` 是画布组件（手势、测量、缩放控件和小地图），`CanvasModeSettings.tsx` 是设置页的开关；两个版式在 `plugins/builtin/home-canvas/` 与 `plugins/builtin/tabs-canvas/`。

已知限制：画布倍率不是 100% 时，在卡片之间拖动标签页的落点判断正常，但被拖动项周围让位的位移会按倍率再缩放一次，观感与 100% 时略有出入。

## 分类、图标与设置表单

内置登记表要求填写 `category` 和 `icon`，第三方清单可省略这两项。分类与图标不授予权限。`category` 取 appearance、effects、intelligence、connections、insights、layouts、other 之一。第三方插件未声明分类时按贡献类型推断。`icon` 是小写连字符的图标名（`^[a-z][a-z0-9-]{0,39}$`），可用名称见 `src/plugins/icons.tsx`；未声明或名称未登记时显示所属分类的默认图标。

带设置 Schema 的插件不必手写 JSON：第三方插件在详情页、内置功能在设置页的条目里，按 Schema 的顶层属性生成表单。布尔值是开关；字符串枚举不超过四项是分段单选，更多则是下拉框；同时声明 `minimum` 和 `maximum` 的数值是滑块，其余数值是数字输入框；字符串是文本框；元素为字符串枚举的数组是多选；其他结构退回该字段的 JSON 文本框。`title`、`description` 作为标签和说明，写成「中文 / English」时按界面语言显示其中一段；`default` 是初始值，也是「恢复默认值」的目标。表单只提交 Schema 声明的属性，`additionalProperties` 不为 false 时保留已有的其他键。详情页仍可切换到 JSON 编辑整份配置；有专用设置页的插件（如图床）不生成表单。

内置插件枚举值的显示名称登记在两种语言 `plugins.json` 的 `settingsOptions.<插件短 id>.<属性名>.<值>`，未登记时显示原值。

## ASCII 终端主题

`markvault.ascii` 归在「主题外观」，默认停用，属于 `interface-theme` 互斥组，同一时间只启用一个。在「设置 → 界面与配色」的界面主题里选择「ASCII 终端」；对应账号偏好 `experimental_ascii_theme_enabled`（迁移 `0133_ascii_theme.sql`）。

启用后整个界面使用等宽字体和直角：卡片、输入框和弹出菜单的边框是 `+--+` 与 `|` 拼成的字符边框，按钮写成 `[ 文字 ]`，开关写成 `[o--]` / `[--#]`，当前导航项前面是 `>` 提示符。明亮模式是纸面终端，暗色模式是黑底终端，配色方案只替换强调色。

主题生效后，选项出现在界面主题选择器的下方：

- 启动序列（`boot`）：每个浏览器会话进入页面时播放一次，约 4 秒，依次是逐字打出启动信息、字符从定位点向外扩散、斜向扫描带揭开界面；点击或按任意键跳过。
- 字符背景（`background`）：字符场、字符雨或关闭。海洋背景开启时不显示字符背景。
- 扫描线（`scanlines`）与故障闪烁（`glitch`，切换页面和悬停标题时的横向错位）。
- 字符密度（`density`）：40–160 的百分比。

关闭交互动效或系统要求减少动态效果时，不播放启动序列和故障闪烁，字符背景保持静止。公开分享页沿用分享者的界面主题，但访客读不到分享者的插件配置：分享页不播放启动序列，其余选项按默认值显示。

实现位于 `plugins/builtin/ascii/`：`style.css` 是配色与组件样式，`frame.ts` 按当前主题色生成字符边框图，`scene.ts` 与 `renderer.ts` 是字符背景和启动序列，`AsciiTheme.tsx` 负责挂载。选项的 Schema 在 `plugins/builtins.json` 的 `theme.ascii.settings`，默认值和取值范围需与`plugins/builtin/ascii/settings.ts` 保持一致。

## 液态玻璃主题

`markvault.liquid-glass` 归在「主题外观」，默认停用，属于 `interface-theme` 互斥组，同一时间只启用一个。在「设置 → 界面与配色」的界面主题里选择「液态玻璃」；对应账号偏好 `experimental_liquid_glass_theme_enabled`（迁移 `0134_liquid_glass_theme.sql`）。

页面沿用 [Liquid Glass 文档](https://liquidglass.onemorethink.dev/docs) 的底色，亮色为 `#fbfbfc`，暗色为 `#08090a`。页头、搜索框、添加书签按钮及表单、移动端底栏和主题预览使用 WebGL2 绘制磨砂、边缘折射和高光。重复出现的书签卡片使用轻量的半透明样式。

- 宽屏的新增书签按钮有独立的「＋」水滴。水滴在按下时融入按钮，松手后回弹。按住按钮拖动时，玻璃随指针拉伸。
- 搜索开始输入后，「×」从搜索框分离。清空后水滴融回搜索框，焦点回到输入框。
- 书签和标签页组的工具栏菜单从按钮拉伸展开，选项依次显现，关闭时收回按钮。
- 点选桌面页头或手机底栏的导航时，选中的玻璃透镜滑到对应入口。书签表单打开时从较小的尺寸弹到原位。

内容区同样使用玻璃材质，覆盖书签的各种视图与页面版式、标签页组、设置、插件管理、统计、Agent 对话和说明页。材质分三种：

- 面板：数量少、面积大的表面，带背景模糊。用于标签侧栏、标签页组的分组树与待办栏、对话框、抽屉和弹出菜单。
- 薄片：成片重复出现的表面，半透明底色加一道顶部高光，不逐个模糊背景。用于书签卡片与列表行、设置分区、插件卡片、统计图表和标签页条目。
- 凹槽：输入框、分段选择器和没有封面时的占位区。

默认的氛围渐变在页面底色上叠了四团固定在视口的环境色（`--lg-wash-a` 至 `--lg-wash-d`），玻璃有颜色可以折射；系统要求减少透明度时不显示。项目的 Tailwind 入口没有加载主题色配置，`bg-card`、`text-muted-foreground`、`border-border` 这类工具类本身不产生样式，`utilities.css` 在本主题范围内为它们补上对应的材质和颜色。

启用交互动效插件时，主题带一套入场、退场和加载动效，时长乘以动效速度，位移乘以动效幅度：

- 切换页面后，内容块依次升起并淡入，侧栏从贴靠的一侧滑入。书签列表沿用「列表入场」选项，换成弹性曲线。
- 对话框从略小的尺寸升起并回弹，菜单淡入并由模糊变清晰，通知从 80% 弹开，抽屉从贴靠的一侧滑入。
- 关闭对话框、菜单、通知和抽屉时播放约 150 毫秒的退场。组件卸载是瞬间完成的，`glass-motion.ts` 监听节点移除，在原位放回一份不可交互的副本（`data-lg-ghost`），播放完退场后清除，各组件不需要改动。
- 加载时骨架屏缓慢呼吸并扫过一道高光，圆环使用强调色。关闭交互动效或系统要求减少动态效果时，其余动画停用，这两种加载指示保留。
- 浏览器支持 `::details-content` 时，折叠内容带高度过渡展开和收起。

主题生效后，可在主题选择器下方调整以下选项，顶部附带实时光学预览舞台，调整草稿时即时反馈：

- 页面背景（`background`）可选纯色（`solid`，默认）、氛围渐变（`ambient`）或棱镜彩幕（`mesh`）。
- 玻璃材质（`material`）可选自适应（`auto`，默认：纯色背景自动采用着色玻璃、彩色背景采用透明折射）、透明折射（`clear`）或着色玻璃（`tinted`）。
- 交互节奏（`tempo`）可选柔和弹性（`default`，默认）或轻快（`quick`，250ms 节奏，同步驱动上游 `setGlassTempo`）。
- 光学曲线（`bendMode`）可选倒角折射（`bezel`，默认）、边缘折射（`edge`）或径向透镜（`radial`）。
- 弹性按钮（沿用设置键 `droplet`）控制玻璃按钮的鼓起、拖拽回弹和水滴融合。
- 流动高光（`highlight`）控制玻璃边缘是否随指针位置改变亮度。
- 滑动透镜（`lens`）控制导航栏与分段选择器切换时的滑动折射玻璃透镜。
- 磨砂强度（`frost`）控制背景的模糊程度，范围为 4–40 像素。
- 折射强度（沿用设置键 `fusion`）控制玻璃边缘扭曲背景的程度，范围为 40%–160%。
- 色散强度（`dispersion`）控制玻璃边缘的彩虹色散程度，范围为 0%–100%。
- 透光饱和度（`saturation`）控制透过玻璃看到的背景鲜艳度，范围为 80%–200%。

设置页遵循 Liquid Glass UI 的「控件用玻璃、面板用普通容器」原则：取消整页外壳与顶栏的 `backdrop-filter` 叠放以保持侧栏吸顶与清晰层次；功能展开列表采用瓦片式手风琴交互（展开项拉开 10px 间距并独立圆角），开关、滑块与分段选择器对齐文档的透镜与 40px 行高 / ≥8px 间距规范。

关闭交互动效或系统要求减少动态效果时，玻璃维持静态折射。浏览器无法启用 WebGL2 时，界面使用 CSS 磨砂样式。系统要求减少透明度时，界面使用更实的底色。应用此主题的公开分享页采用默认玻璃选项。

实现位于 `plugins/builtin/liquid-glass/`。`LiquidGlass.tsx` 提供主题配置和表面组件，`style.css` 提供备用材质与主题样式，`utilities.css` 补齐工具类，`surfaces.css` 是各页面的表面，`motion.css` 与 `glass-motion.ts` 是动效，`vendor/` 保留上游源码。选项的 Schema 在 `plugins/builtins.json` 的 `theme.liquid-glass.settings`。`plugins/builtin/liquid-glass/settings.ts` 定义前端默认值，并把保存的 `droplet`、`fusion` 分别映射为 `elastic`、`refraction`。上游 MIT 许可证随构建产物发布，见 [许可证文件](../public/licenses/bilalgursen-liquid-glass.txt)。

## 页面加载速度插件

`markvault.page-speed` 默认停用，启用后在页头显示页面加载与站内切换耗时，数据只在当前页面内存中使用。口径与边界见 [页面加载速度插件](page-speed-plugin.md)。
