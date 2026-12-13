// Package plugins 由应用入口装配内置实现，插件内核不依赖此包。
package plugins

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"fmt"
	"io"
	"regexp"
	"sort"
	"strings"

	"markvault/internal/plugin"
)

// 仅使用随程序编译的登记表。分区、页面和面板属性供前端使用，不进入第三方清单协议。
//
//go:embed builtins.json
var builtinData []byte

type builtin struct {
	section       string
	Name          string         `json:"name"`
	Kind          string         `json:"kind"`
	Category      string         `json:"category"`
	Icon          string         `json:"icon"`
	Contribution  string         `json:"contribution"`
	Description   string         `json:"description"`
	OptIn         bool           `json:"optIn"`
	Preference    string         `json:"preference"`
	Exclusive     string         `json:"exclusive"`
	Fallback      bool           `json:"fallback"`
	Permissions   []string       `json:"permissions"`
	Settings      map[string]any `json:"settings"`
	Page          string         `json:"page"`
	Picker        bool           `json:"picker"`
	DesktopOnly   bool           `json:"desktopOnly"`
	SelfManaged   bool           `json:"selfManaged"`
	SettingsTitle string         `json:"settingsTitle"`
}

// InterfaceThemeGroup 是界面主题的互斥组。
const InterfaceThemeGroup = "interface-theme"

var (
	columnPattern       = regexp.MustCompile(`^[a-z][a-z0-9_]*_enabled$`)
	themeColumnPattern  = regexp.MustCompile(`^experimental_[a-z0-9]+(_[a-z0-9]+)*_theme_enabled$`)
	iconPattern         = regexp.MustCompile(`^[a-z][a-z0-9-]{0,39}$`)
	contributionPattern = regexp.MustCompile(`^[a-z][a-z0-9_-]{0,47}$`)
	layoutPattern       = regexp.MustCompile(`^(view|tag|tab)-[a-z0-9]+(-[a-z0-9]+)*$`)
)

// encoding/json 默认用后值覆盖同名键，先检查各层对象，包括登记项和设置结构。
func checkBuiltinKeys(d *json.Decoder) error {
	token, err := d.Token()
	if err != nil {
		return err
	}
	if token != json.Delim('{') && token != json.Delim('[') {
		return nil
	}
	seen := map[string]bool{}
	for d.More() {
		if token == json.Delim('{') {
			key, err := d.Token()
			if err != nil {
				return err
			}
			name, ok := key.(string)
			if !ok {
				return fmt.Errorf("内置插件登记表的键必须是字符串")
			}
			if seen[name] {
				return fmt.Errorf("内置插件登记表键重复 %q", name)
			}
			seen[name] = true
		}
		if err := checkBuiltinKeys(d); err != nil {
			return err
		}
	}
	_, err = d.Token()
	return err
}

func decodeBuiltins(data []byte) (map[string]builtin, error) {
	if err := checkBuiltinKeys(json.NewDecoder(bytes.NewReader(data))); err != nil {
		return nil, err
	}
	d := json.NewDecoder(bytes.NewReader(data))
	d.DisallowUnknownFields()
	var sections map[string]map[string]builtin
	if err := d.Decode(&sections); err != nil {
		return nil, fmt.Errorf("内置插件登记表结构无效: %w", err)
	}
	if len(sections) == 0 || d.Decode(new(any)) != io.EOF {
		return nil, fmt.Errorf("内置插件登记表为空或含多余内容")
	}
	entries := map[string]builtin{}
	columns := map[string]string{}
	fallback := ""
	for section, items := range sections {
		if strings.TrimSpace(section) == "" || len(items) == 0 {
			return nil, fmt.Errorf("内置插件分区无效或为空 %q", section)
		}
		for short, b := range items {
			id := "markvault." + short
			if _, exists := entries[id]; exists {
				return nil, fmt.Errorf("内置插件重复登记 %s", id)
			}
			b.section = section
			if b.Contribution == "" {
				b.Contribution = short
			}
			if b.Permissions == nil {
				b.Permissions = []string{}
			}
			if err := b.validate(short); err != nil {
				return nil, fmt.Errorf("内置插件 %s: %w", id, err)
			}
			if b.Preference != "" {
				if other := columns[b.Preference]; other != "" {
					return nil, fmt.Errorf("内置插件 %s 与 %s 重复绑定偏好 %s", id, other, b.Preference)
				}
				columns[b.Preference] = id
			}
			if b.Fallback {
				if fallback != "" {
					return nil, fmt.Errorf("界面主题 %s 与 %s 重复登记为兜底", id, fallback)
				}
				fallback = id
			}
			entries[id] = b
		}
	}
	if fallback == "" {
		return nil, fmt.Errorf("缺少兜底界面主题")
	}
	return entries, nil
}

func (b builtin) validate(short string) error {
	if !plugin.IDPattern.MatchString("markvault."+short) || !contributionPattern.MatchString(b.Contribution) {
		return fmt.Errorf("插件或贡献标识无效")
	}
	if strings.TrimSpace(b.Name) == "" || !iconPattern.MatchString(b.Icon) || !plugin.Has(plugin.Categories, b.Category) || !plugin.Has(plugin.Kinds, b.Kind) {
		return fmt.Errorf("名称、图标、分类或类型无效")
	}
	for i, permission := range b.Permissions {
		if !plugin.Has(plugin.Permissions, permission) || plugin.Has(b.Permissions[:i], permission) {
			return fmt.Errorf("权限无效或重复 %q", permission)
		}
	}
	if b.Preference != "" && (!columnPattern.MatchString(b.Preference) || b.OptIn) {
		return fmt.Errorf("偏好绑定无效 %q", b.Preference)
	}
	// 前端按分区和短 ID 识别布局。其他分区也有 tag- 前缀，例如标签热度。
	if (b.section == "layouts") != (b.Category == "layouts") {
		return fmt.Errorf("布局分区与分类不一致")
	}
	if b.section == "layouts" && (b.Kind != "panel" || !b.OptIn || !layoutPattern.MatchString(short) || short == "tab-default") {
		return fmt.Errorf("布局应为按需启用的面板，名称须以 view-、tag- 或 tab- 开头且不与默认布局重名")
	}
	if b.Settings != nil {
		if err := plugin.CheckSchema(b.Settings, 0); err != nil {
			return fmt.Errorf("设置无效: %w", err)
		}
	}
	return b.validatePicker(short)
}

// 页面版式与界面主题共用选择器，只有界面主题参与互斥并使用主题偏好。
func (b builtin) validatePicker(short string) error {
	prefix, name, found := strings.Cut(short, "-")
	shell := found && (prefix == "home" || prefix == "tabs")
	themePreference := strings.HasSuffix(b.Preference, "_theme_enabled") || (b.Kind == "theme" && b.Preference != "")
	if !shell && !b.Picker && b.Exclusive == "" && !b.Fallback && !themePreference {
		return nil
	}
	if b.section != "theme" || b.Kind != "theme" || b.Category != "appearance" || !b.Picker {
		return fmt.Errorf("选择器条目必须是 theme 分区的外观主题")
	}
	if shell {
		if name == "" || name == "default" || !b.OptIn || b.Exclusive != "" || b.Fallback {
			return fmt.Errorf("页面版式名称或启停方式无效")
		}
		return nil
	}
	if short == "default" || b.Exclusive != InterfaceThemeGroup || b.OptIn {
		return fmt.Errorf("界面主题名称或互斥策略无效")
	}
	if b.Fallback && b.Preference != "" {
		return fmt.Errorf("兜底界面主题不能绑定偏好")
	}
	if !b.Fallback && !themeColumnPattern.MatchString(b.Preference) {
		return fmt.Errorf("界面主题必须绑定 experimental_*_theme_enabled 偏好")
	}
	return nil
}

var builtins = func() map[string]builtin {
	entries, err := decodeBuiltins(builtinData)
	if err != nil {
		panic(err)
	}
	return entries
}()

// 保留旧版导出映射的快照，调用方的修改不会影响后续装配。
var PreferenceBindings, ExclusiveGroups = func() (map[string]string, map[string]string) {
	p := Policy()
	return p.Preferences, p.Exclusive
}()

// Policy 由同一批登记项生成。每次装配独立创建映射，避免不同服务实例共享可变状态。
func Policy() plugin.Policy {
	p := plugin.Policy{
		Preferences: map[string]string{}, Exclusive: map[string]string{},
		DefaultDisabled: map[string]bool{}, Fallback: map[string]bool{},
	}
	for id, b := range builtins {
		if b.Preference != "" {
			p.Preferences[id] = b.Preference
		}
		if b.Exclusive != "" {
			p.Exclusive[id] = b.Exclusive
		}
		if b.OptIn {
			p.DefaultDisabled[id] = true
		}
		if b.Fallback {
			p.Fallback[id] = true
		}
	}
	return p
}

func Builtins() map[string]plugin.Manifest {
	result := make(map[string]plugin.Manifest, len(builtins))
	for id, b := range builtins {
		result[id] = plugin.Manifest{
			ID: id, Version: "1.0.0", API: "^1.0.0", Author: "MarkVault",
			Name: b.Name, Description: b.Description, Category: b.Category, Icon: b.Icon,
			Permissions: b.Permissions, Settings: b.Settings,
			Contributes: []plugin.Contribution{{ID: b.Contribution, Kind: b.Kind, Title: b.Name}},
		}
	}
	return result
}

// 布局偏好沿用已有短名称。标签页组布局只保存在浏览器，不写入账号偏好。
func layoutPreferences() map[string][]string {
	options := map[string][]string{}
	columns := map[string]string{"markvault.view": "view_mode", "markvault.tag": "tag_layout"}
	for id, b := range builtins {
		if b.section != "layouts" {
			continue
		}
		prefix, value, _ := strings.Cut(id, "-")
		if column := columns[prefix]; column != "" {
			options[column] = append(options[column], value)
		}
	}
	for _, values := range options {
		sort.Strings(values)
	}
	return options
}
