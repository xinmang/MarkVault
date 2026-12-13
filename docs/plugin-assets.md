# 第三方沙盒页面的包内资源

页面可以直接引用同一 ZIP 里的脚本、样式表和图片。打包工具、目录审核命令和服务端安装流程都会预检页面。服务端在读取入口时生成一份自包含的 HTML。ZIP 保留源文件，编译不会写回原包，也不会执行脚本、读取包外文件或发起网络请求。已有自包含页面可以继续使用。

仓库的 [sky 示例](../plugins/examples/sky)包含 HTML、脚本、样式表和 SVG。运行 `go run ./cmd/markvault-plugin pack plugins/examples/sky sky.zip`，在插件管理页上传并启用。普通页面显示被动背景，打开 `/p/examples.sky/sky` 后改为独立交互画布。

## 最小可运行示例

在工作区外准备一个 `demo` 目录，按下面的路径保存五个 UTF-8 文件。示例使用 `example.assets` 作为插件 ID，`preview` 作为贡献 ID，不需要任何权限。

**`manifest.json`**

```json
{
  "id": "example.assets",
  "name": "包内资源演示",
  "author": "示例",
  "version": "1.0.0",
  "api": "^1.0.0",
  "permissions": [],
  "contributes": [
    { "id": "preview", "kind": "page", "title": "资源预览", "entry": "ui/index.html" }
  ]
}
```

**`ui/index.html`**

```html
<!doctype html>
<meta charset="utf-8">
<link rel="stylesheet" href="../styles/main.css">
<img src="../images/dot.svg" alt="绿色圆点" width="32" height="32">
<h1 id="status">脚本尚未执行</h1>
<script src="./main.js"></script>
```

**`ui/main.js`**

```js
document.querySelector('#status').textContent = '包内脚本已执行'
```

**`styles/main.css`**

```css
h1 {
  color: #2457ac;
  padding-left: 30px;
  background: url('../images/dot.svg') no-repeat left center / 20px 20px;
}
```

**`images/dot.svg`**

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <circle cx="16" cy="16" r="14" fill="#16845b"/>
</svg>
```

### 打包与浏览器验证

1. 在仓库根目录运行 `go run ./cmd/markvault-plugin pack <demo目录> <输出路径.zip>`，输出文件放在源目录之外。`pack` 会先检查每个不同的页面入口，发现无效引用时打印入口与错误并停止写出。`validate` 仍只检查清单。
2. 使用包含本次变更的服务端，在插件管理中安装 ZIP，并用当前账号启用插件。打开 `/p/example.assets/preview`。页面应显示蓝色的“包内脚本已执行”，上方和文字左侧各有一个绿色圆点。
3. 在开发者工具的网络面板筛选 `example.assets/assets/`。每次加载页面，宿主通过 `GET /api/v1/plugins/example.assets/assets/ui/index.html` 获取页面。浏览器无需单独请求 `main.js`、`main.css` 或 `dot.svg`。开发模式可能重复挂载页面。
4. 查看该响应的 `data.content` 和 `data.revision`。前者是 UTF-8 HTML 的 Base64，后者应与当前插件状态一致。将 `data.content` 的值代入 `new TextDecoder().decode(Uint8Array.from(atob(content), c => c.charCodeAt(0)))` 可查看内联后的脚本、样式和图片。页面仍通过 `pluginAPI.asset(plugin, entry)` 校验版本，版本变化时应刷新插件目录后重新打开。
5. 将样式表里的图片路径改成 `../images/missing.svg` 并重新打包，预期能看到 `styles/main.css` 和缺失文件名。直接上传未经预检的 ZIP 时，服务端在执行安装或升级回调之前拒绝该包，当前版本和配置不变。

## 引用规则

- `page`、`panel`、`background` 和 `action` 贡献使用清单中声明的 `entry`。HTML 里的相对路径从入口目录开始计算。外部 CSS 的 `url()` 从 CSS 自己所在的目录开始计算。内联 `<style>` 和 `style` 属性以 HTML 为基准。
- 路径区分大小写，使用 `/`。支持 `./`、不越出包根的 `../` 和一次百分号解码，例如 `my%20icon.png`。不接受绝对路径、协议地址、反斜线、查询参数、文件片段和重复编码。CSS 的本页引用 `url(#id)` 原样保留。
- `<script src>` 支持 `.js`、`.mjs`。脚本内容直接放在原标签位置，保留 `type="module"` 等属性。请将普通脚本放在需要操作的元素之后，内联普通脚本不会按外部脚本的 `defer` 或 `async` 时序执行。外部脚本标签需要显式闭合，正文仅允许空白。请提前合并模块依赖，编译器不会解析 JavaScript 导入、动态拼接的路径或运行时请求。
- `<link rel="stylesheet" href>` 支持 `.css`，转换为 `<style>`，保留 `media` 等属性。样式内支持静态 `url(...)`，可加单引号或双引号。请预先合并 `@import`。不支持 `image-set()`、`src()`、字符串外的 CSS 转义或带转义的包内路径。
- `<img src>`、`<link rel="icon" href>` 和 CSS 图片支持 PNG、JPEG、GIF、WebP、SVG。包内图片按类型检查后转为 Base64 数据地址。SVG 只作为图片，内部依赖不会继续展开。已有 `data:image/` 图片、CSS `data:` 和内联脚本可继续使用。请用单个 `src` 代替 `srcset`。
- 外部脚本或样式表不接受 `integrity`。文件中出现不区分大小写的 `</script` 或 `</style` 对应结束标记时拒绝内联。编译器不执行 JS、不做完整 CSS 语法检查，也不完整解码图片像素。

## 限额与错误

| 项目 | 每个页面的上限 |
| --- | --- |
| 入口或单个被引用文件 | 2 MiB |
| 包内文件引用次数，含重复引用和 CSS 图片 | 64 次 |
| 入口加所有引用的原始字节 | 8 MiB |
| 内联后的 HTML，在 JSON 的 Base64 编码前 | 8 MiB |
| 单个 HTML 标签的属性 | 128 个 |
| 引用路径与解析后的包内路径 | 分别为 1024 和 240 字节 |
| SVG 元素嵌套 | 128 层 |

资源接口沿用登录、插件启停和版本检查。未声明或不存在的页面入口返回 HTTP 404，已停用的插件返回 HTTP 409，引用缺失、类型不匹配、路径无效或超限返回 HTTP 400。沙盒页面只显示通用加载错误，具体原因可在接口响应或打包命令输出中查看。

宿主仍将 SDK 桥和 CSP 放在页面内容之前，iframe 仅有 `allow-scripts`。不增加同源身份、网络权限或新的静态文件路由。编译只处理上述静态引用，其他浏览器行为仍受原有沙盒和 CSP 限制。
