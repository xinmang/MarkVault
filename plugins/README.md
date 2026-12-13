# MarkVault 插件目录

## 新增内置插件

1. 在 [builtins.json](builtins.json) 的已有设置分区下添加唯一短 ID，填写 `name`、`kind`、`category`、`icon`。可参考 `statistics` 下的 `page-speed`。默认关闭用 `optIn: true`。绑定账号开关时改用 `preference`，新增偏好列需单独写迁移并更新前端类型。
2. 接入功能实现。普通表单由 `settings` 的 JSON Schema 生成。专用设置面板按[面板接口](builtin/settings/types.ts)实现，在 [registry.tsx](builtin/settings/registry.tsx) 里用 `panel()` 登记动态导入，界面主题预览登记在 [ThemePreview.tsx](builtin/settings/ThemePreview.tsx)。布局和版式通过 `import()` 登记组件加载器，不要在菜单或宿主页面直接导入视图实现。
3. 视觉插件在 [visuals/](builtin/visuals/) 解析偏好并挂载效果。首帧样式和业务上下文保持稳定，可选脚本按需加载并单独处理失败。接入位置及测试见[内置视觉效果](../docs/plugins.md#内置视觉效果)。
4. 补齐 `src/i18n/locales/` 下的中英文翻译，重新构建并验证设置入口和启停行为。

[builtins.go](builtins.go) 和 [builtins.ts](../src/plugins/builtins.ts) 共用编译期登记表。清单、启停策略和设置导航从表中读取，宿主不会扫描 `builtin/` 加载代码。详见[内置插件开发步骤](../docs/plugins.md#新增内置插件)、[布局视图](../docs/plugins.md#布局视图插件)和[页面版式](../docs/plugins.md#页面版式插件)。

## 第三方插件

第三方插件使用独立的 `manifest.json`，按[打包说明](../docs/plugins.md#第三方插件与打包)生成 ZIP，无需修改内置登记表。[catalog.go](catalog.go) 将 [packages/](packages/) 的三个示例 ZIP 嵌入离线目录。[sky](examples/sky) 是单独打包的多文件背景示例。官方目录、社区目录的来源判定和发布前审核见[目录文档](../docs/plugin-catalog.md)。

安装、权限和存储由后端宿主 `internal/plugin/` 管理，前端沙盒与 SDK 位于 `src/plugins/`。开发示例见[包内资源](../docs/plugin-assets.md)和[脚本生命周期](../docs/plugin-lifecycle.md)。
