package server

import (
	"slices"
	"strings"
	"testing"
)

func TestShareSettingsRegenerateSlug(t *testing.T) {
	f := setup(t)
	token, _ := f.account("share_owner")
	const path = "/api/v1/settings/share"
	check(t, f.request("PUT", path, token, object{"enabled": true, "slug": "saved-share"}), 200)
	check(t, f.request("GET", "/api/public/saved-share", "", nil), 200)

	// 首次使用设置表单的实际请求，再仅携带重新生成指令，确保未传的设置得以保留。
	previous := "saved-share"
	for _, body := range []object{
		{"regenerate_slug": true, "enabled": true, "title": "收藏夹", "description": "公开书签"},
		{"regenerate_slug": true},
	} {
		share := data(t, f.request("PUT", path, token, body), 200)["share"].(map[string]any)
		slug := str(share["slug"])
		if !slugPattern.MatchString(slug) || strings.EqualFold(slug, previous) {
			t.Fatalf("分享后缀未有效更新：%q -> %q", previous, slug)
		}
		saved := data(t, f.request("GET", path, token, nil), 200)["share"].(map[string]any)
		if saved["slug"] != slug || saved["enabled"] != true || saved["title"] != "收藏夹" || saved["description"] != "公开书签" {
			t.Fatalf("重新读取的分享设置不正确：%v", saved)
		}
		check(t, f.request("GET", "/api/public/"+previous, "", nil), 404)
		check(t, f.request("GET", "/api/public/"+slug, "", nil), 200)
		previous = slug
	}
}

func TestShareSettingsRegenerateValidationAndNormalSave(t *testing.T) {
	f := setup(t)
	token, _ := f.account("share_form")
	const path = "/api/v1/settings/share"
	check(t, f.request("PUT", path, token, object{"enabled": true, "slug": "My-Share"}), 200)
	for _, value := range []any{"true", 1, nil} {
		check(t, f.request("PUT", path, token, object{"regenerate_slug": value, "enabled": false}), 400)
	}
	check(t, f.request("GET", "/api/public/my-share", "", nil), 200)
	share := data(t, f.request("PUT", path, token, object{"regenerate_slug": false, "enabled": false}), 200)["share"].(map[string]any)
	if share["slug"] != "my-share" || share["enabled"] != false {
		t.Fatalf("关闭分享应保留手动设置的后缀：%v", share)
	}
	share = data(t, f.request("PUT", path, token, object{"regenerate_slug": true}), 200)["share"].(map[string]any)
	slug := str(share["slug"])
	if share["enabled"] != false || !slugPattern.MatchString(slug) || slug == "my-share" {
		t.Fatalf("单独更换后缀不应开启分享：%v", share)
	}
	check(t, f.request("GET", "/api/public/"+slug, "", nil), 404)
	check(t, f.request("PUT", path, token, object{"enabled": true}), 200)
	check(t, f.request("GET", "/api/public/"+slug, "", nil), 200)
}

func TestPublicShareHomeShells(t *testing.T) {
	f := setup(t)
	owner, _ := f.account("share_layouts")
	check(t, f.request("PUT", "/api/v1/settings/share", owner, object{"enabled": true, "slug": "public-layouts"}), 200)
	read := func(suffix string) []string {
		t.Helper()
		result := data(t, f.request("GET", "/api/public/public-layouts"+suffix, "", nil), 200)
		values := result["preferences"].(object)["home_shells"].([]any)
		var names []string
		for _, value := range values {
			names = append(names, value.(string))
		}
		return names
	}
	// 无需分享者逐一启用，也不向访客下发账号插件目录或标签页组版式。
	want := []string{"canvas", "launchpad", "reader", "tagboard", "topbar"}
	if got := read(""); !slices.Equal(got, want) {
		t.Fatalf("分享页版式不完整：%v", got)
	}
	const admin = "/api/v1/plugin-admin/markvault.home-reader/"
	check(t, f.request("POST", admin+"disable", owner, nil), 200)
	if got := read("?page_size=3"); !slices.Equal(got, []string{"canvas", "launchpad", "tagboard", "topbar"}) {
		t.Fatalf("全站停用的版式仍可选：%v", got)
	}
	check(t, f.request("POST", admin+"allow", owner, nil), 200)
	if got := read(""); !slices.Equal(got, want) {
		t.Fatalf("重新启用后版式未恢复：%v", got)
	}
}
