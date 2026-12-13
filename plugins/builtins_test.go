package plugins

import (
	"maps"
	"strings"
	"testing"

	"markvault/internal/plugin"
)

func TestBrowserExtensionBuiltin(t *testing.T) {
	manifest, ok := Builtins()["markvault.browser-extension"]
	if !ok {
		t.Fatal("浏览器扩展必须注册到内置插件目录")
	}
	if len(manifest.Permissions) != 0 || len(manifest.Contributes) != 1 || manifest.Contributes[0].Kind != "page" {
		t.Fatal("浏览器扩展下载入口应作为无额外权限的页面插件")
	}
}

func TestBuiltinRegistryIsConsistent(t *testing.T) {
	manifests := Builtins()
	if len(manifests) != len(builtins) {
		t.Fatal("内置插件 ID 重复")
	}
	for id, manifest := range manifests {
		// 内置实现由宿主直接装配，不走第三方贡献的入口与动效约束，这里只核对展示信息和设置结构。
		if !plugin.IDPattern.MatchString(id) || len(manifest.Contributes) != 1 || !plugin.Has(plugin.Kinds, manifest.Contributes[0].Kind) {
			t.Fatal("内置清单无效", id)
		}
		if !plugin.Has(plugin.Categories, manifest.Category) || manifest.Icon == "" {
			t.Fatal("内置插件必须声明分类和图标", id)
		}
		if manifest.Settings != nil {
			if err := plugin.CheckSchema(manifest.Settings, 0); err != nil {
				t.Fatal("内置插件的设置结构无效", id, err)
			}
		}
	}
}

func TestBuiltinPolicyCompatibility(t *testing.T) {
	p := Policy()
	bindings := map[string]string{
		"markvault.vibehub":      "experimental_vibehub_theme_enabled",
		"markvault.uiux-pro":     "experimental_uiux_pro_theme_enabled",
		"markvault.ascii":        "experimental_ascii_theme_enabled",
		"markvault.liquid-glass": "experimental_liquid_glass_theme_enabled",
		"markvault.motion":       "motion_enabled",
		"markvault.tag-heat":     "experimental_tag_heat_enabled",
		"markvault.hover-card":   "experimental_hover_card_enabled",
		"markvault.url-privacy":  "experimental_url_privacy_enabled",
	}
	if !maps.Equal(p.Preferences, bindings) || !maps.Equal(PreferenceBindings, bindings) {
		t.Fatal("旧偏好绑定发生变化", p.Preferences)
	}
	themes := map[string]string{}
	for _, short := range []string{"classic", "vibehub", "uiux-pro", "ascii", "liquid-glass"} {
		themes["markvault."+short] = InterfaceThemeGroup
	}
	if !maps.Equal(p.Exclusive, themes) || !maps.Equal(ExclusiveGroups, themes) || !maps.Equal(p.Fallback, map[string]bool{"markvault.classic": true}) {
		t.Fatal("界面主题互斥或兜底规则发生变化", p.Exclusive, p.Fallback)
	}
	if len(p.ExclusivePreferences("experimental_ascii_theme_enabled")) != 3 || len(p.ExclusivePreferences("motion_enabled")) != 0 {
		t.Fatal("只有非兜底界面主题的偏好应互斥")
	}
	for _, id := range []string{"markvault.image-hosting", "markvault.passkey", "markvault.page-speed", "markvault.home-reader", "markvault.tab-board"} {
		if !p.DefaultDisabled[id] {
			t.Fatal("按需启用的插件不应默认打开", id)
		}
	}
	clear(p.Preferences)
	clear(p.Exclusive)
	if !maps.Equal(PreferenceBindings, bindings) || !maps.Equal(ExclusiveGroups, themes) || !maps.Equal(Policy().Preferences, bindings) {
		t.Fatal("策略映射不应与兼容变量或其他实例共享")
	}
}

func TestBuiltinRegistryRejectsInvalidEntries(t *testing.T) {
	const classic = `"classic":{"name":"经典","kind":"theme","icon":"star","category":"appearance","picker":true,"exclusive":"interface-theme","fallback":true}`
	const theme = `"blue":{"name":"蓝色","kind":"theme","icon":"star","category":"appearance","picker":true,"exclusive":"interface-theme","preference":"experimental_blue_theme_enabled"}`
	const layout = `"tag-cloud":{"name":"标签云","kind":"panel","icon":"cloud","category":"layouts","optIn":true}`
	const motion = `"motion":{"name":"动效","kind":"motion","icon":"star","category":"effects","preference":"motion_enabled"}`
	const valid = `{"theme":{` + classic + `,` + theme + `},"layouts":{` + layout + `},"motion":{` + motion + `}}`
	if _, err := decodeBuiltins([]byte(valid)); err != nil {
		t.Fatal("基准登记表应有效", err)
	}
	for _, tc := range []struct{ name, old, replacement string }{
		{"空表", valid, `{}`},
		{"多余内容", valid, valid + `{}`},
		{"重复分区", `"theme":`, `"theme":{` + classic + `},"theme":`},
		{"重复短标识", motion, motion + `,` + motion},
		{"跨分区重名", `"motion":{`, `"basic":{"motion":{"name":"开关","kind":"panel","icon":"star","category":"other"}},"motion":{`},
		{"重复字段", `"optIn":true`, `"optIn":false,"optIn":true`},
		{"未知字段", `"optIn":true`, `"optIn":true,"typo":true`},
		{"无效标识", `"motion":{"name"`, `"bad.id":{"name"`},
		{"无效贡献", `"name":"动效"`, `"name":"动效","contribution":"bad.id"`},
		{"未知权限", `"name":"动效"`, `"name":"动效","permissions":["unknown"]`},
		{"重复权限", `"name":"动效"`, `"name":"动效","permissions":["network.fetch","network.fetch"]`},
		{"错误设置", `"name":"动效"`, `"name":"动效","settings":{"type":"invalid"}`},
		{"重复偏好", motion, motion + `,` + strings.Replace(motion, `"motion":`, `"other":`, 1)},
		{"非法偏好列", `motion_enabled`, `motion.enabled`},
		{"偏好与默认停用冲突", `"name":"动效"`, `"name":"动效","optIn":true`},
		{"布局分区", `"layouts":`, `"basic":`},
		{"布局分类", `"category":"layouts"`, `"category":"effects"`},
		{"布局类型", `"panel"`, `"page"`},
		{"布局默认启用", `"optIn":true`, `"optIn":false`},
		{"图标无效", `"icon":"cloud"`, `"icon":"Bad.Icon"`},
		{"布局名称为空", `tag-cloud`, `tag-`},
		{"布局前缀错误", `tag-cloud`, `tabs-cloud`},
		{"标签页组默认布局重名", `tag-cloud`, `tab-default`},
		{"版式占用默认名称", theme, `"home-default":{"name":"版式","kind":"theme","icon":"star","category":"appearance","picker":true,"optIn":true}`},
		{"版式混入界面主题", `"blue":`, `"tabs-blue":`},
		{"界面主题占用默认名称", `"blue":`, `"default":`},
		{"主题分区", `"theme":`, `"basic":`},
		{"主题类型", `"kind":"theme"`, `"kind":"panel"`},
		{"主题选择器缺失", `"picker":true`, `"picker":false`},
		{"未知互斥组", `interface-theme`, `interface-typo`},
		{"缺少兜底", classic + `,`, ``},
		{"重复兜底", theme, strings.Replace(classic, `classic`, `other`, 1)},
		{"兜底绑定偏好", `"fallback":true`, `"fallback":true,"preference":"experimental_classic_theme_enabled"`},
		{"兜底默认停用", `"fallback":true`, `"fallback":true,"optIn":true`},
		{"主题缺少偏好", `,"preference":"experimental_blue_theme_enabled"`, ``},
		{"主题绑定普通开关", `experimental_blue_theme_enabled`, `other_enabled`},
		{"普通开关绑定主题偏好", `motion_enabled`, `experimental_red_theme_enabled`},
		{"未分组的主题绑定普通偏好", theme, `"blue":{"name":"蓝色","kind":"theme","icon":"star","category":"appearance","preference":"blue_enabled"}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			input := strings.Replace(valid, tc.old, tc.replacement, 1)
			if input == valid {
				t.Fatal("测试未改变基准登记表")
			}
			if _, err := decodeBuiltins([]byte(input)); err == nil {
				t.Fatal("错误登记未被拒绝", input)
			}
		})
	}
}
