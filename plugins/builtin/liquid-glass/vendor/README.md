# Liquid Glass UI 上游源码

本目录取自 [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass/tree/6dedc5d0e7f54b04740bf250d82dab23f9f0a72e) 的 `src/components/liquid-glass/`。构建产物通过静态文件附带 [上游 MIT 许可证](../../../../public/licenses/bilalgursen-liquid-glass.txt)。

- `engine.ts` 与 `dom-snapshot.ts` 提供 WebGL2 渲染和背景采样。
- `glass-layer.tsx` 复用上游的玻璃表面。样式由 MarkVault 的主题提供，适配 React 18 的样式加载方式。指针照明遵从主题的流动高光选项。
- `glass-popup.tsx` 提供工具栏菜单的双画布拉伸和收回。菜单以 MarkVault 的点击事件开合，绘制第一帧后启用玻璃材质。
- `glass-lens.tsx` 提供滑动选择透镜，支持 `data-glass-option` 标记的导航按钮。
- 源码保留上游代码风格和类型边界。升级时对照固定版本复核本地适配。
