package server

import (
	"slices"
	"strings"
	"testing"
)

func TestBuiltinRegistryBooleanPreferences(t *testing.T) {
	f := setup(t)
	token, _ := f.account("alice")
	s := f.handler.(*Server)
	const path = "/api/v1/preferences"
	initial := data(t, f.request("GET", path, token, nil), 200)["preferences"].(object)
	// 与宿主已有开关重名时，列会被注册两次，即使接口仍能读写也要报错。
	counts := map[string]int{}
	for _, key := range s.preferenceBools {
		counts[key]++
	}
	for id, key := range s.bundle.Policy.Preferences {
		t.Run(id, func(t *testing.T) {
			_, enum := preferenceEnums[key]
			_, numeric := preferenceRanges[key]
			if counts[key] != 1 || enum || numeric {
				t.Fatalf("偏好 %s 未登记为独立的布尔开关或与宿主字段重名", key)
			}
			if _, ok := initial[key].(bool); !ok {
				t.Fatalf("账号偏好 %s 缺失或不是布尔值，得到 %v", key, initial[key])
			}
			check(t, f.request("PATCH", path, token, object{key: 1}), 400)
			for _, value := range []bool{true, false} {
				prefs := data(t, f.request("PATCH", path, token, object{key: value}), 200)["preferences"].(object)
				if prefs[key] != value {
					t.Fatalf("保存 %s=%t 后读到 %v", key, value, prefs[key])
				}
			}
		})
	}
}

func TestBuiltinRegistryLayoutPreferences(t *testing.T) {
	f := setup(t)
	token, _ := f.account("alice")
	const path = "/api/v1/preferences"
	options := f.handler.(*Server).bundle.PreferenceOptions
	if len(options) != 2 || !slices.Equal(options["view_mode"], []string{"domains", "focus", "gallery", "timeline"}) ||
		!slices.Equal(options["tag_layout"], []string{"bars", "cloud"}) {
		t.Fatalf("布局账号偏好与原有取值不符 %v", options)
	}
	for key, extra := range options {
		core := strings.Fields(preferenceEnums[key])
		for _, value := range extra {
			if slices.Contains(core, value) {
				t.Fatalf("布局 %s=%s 与宿主取值重名", key, value)
			}
		}
		for _, value := range append(core, extra...) {
			prefs := data(t, f.request("PATCH", path, token, object{key: value}), 200)["preferences"].(object)
			if prefs[key] != value {
				t.Fatalf("保存 %s=%s 后读到 %v", key, value, prefs[key])
			}
		}
	}
	// 同前缀的标签热度、浏览器本地布局及其他列的选项均不能写入。
	for _, body := range []object{
		{"tag_layout": "heat"}, {"tag_layout": "gallery"}, {"view_mode": "cloud"},
		{"view_mode": "board"}, {"tab_layout": "compact"}, {"view_mode": true},
	} {
		check(t, f.request("PATCH", path, token, body), 400)
	}
}
