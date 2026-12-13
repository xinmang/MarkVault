package server

import (
	"reflect"
	"testing"

	"markvault/plugins"
)

// 使用相同调用身份，对比 REST 与工具的可见字段，外层 URL 参数不应影响工具查询。
func TestBuiltinToolBusinessParity(t *testing.T) {
	f := setup(t)
	token, _ := f.account("toolparity")
	key := str(data(t, f.request("POST", "/api/v1/settings/api-keys", token, object{"name": "工具接口", "permissions": []string{"bookmarks.*", "tags.*", "tab_groups.*", "user.read"}}), 201)["key"])
	called := map[string]bool{}
	call := func(name string, args object) object {
		t.Helper()
		name = "markvault_" + name
		response := check(t, f.request("POST", "/api/mcp?keyword=ignored&page_cursor=invalid&limit=-1", key, object{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": object{"name": name, "arguments": args}}), 200)
		result := response["result"].(object)
		if result["isError"] != false {
			t.Fatalf("%s 调用失败 %v", name, result)
		}
		called[name] = true
		return result["structuredContent"].(object)
	}
	compare := func(name, path string, args object) {
		t.Helper()
		got := call(name, args)
		want := data(t, f.request("GET", "/api/v1/agent/"+path, key, nil), 200)
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("%s 与 REST 结果不一致，得到 %v，预期 %v", name, got, want)
		}
	}
	compare("get_account", "me", nil)
	tag := call("create_tag", object{"name": "标签一", "confirm": true})["tag"].(object)
	tid := str(tag["id"])
	call("update_tag", object{"id": tid, "name": "标签二", "confirm": true})
	compare("get_tag", "tags/"+tid, object{"id": tid})
	compare("list_tags", "tags", nil)
	create := object{"title": "示例", "url": "https://test.example/one", "tag_ids": []string{tid}, "confirm": true}
	bid := str(call("create_bookmark", create)["bookmark"].(object)["id"])
	if call("create_bookmark", create)["already_exists"] != true {
		t.Fatal("重复保存兼容行为已改变")
	}
	call("update_bookmark", object{"id": bid, "title": "示例二", "is_pinned": false, "confirm": true})
	compare("list_bookmarks", "bookmarks?tags="+tid+"&page_size=1&pinned=false", object{"tag_ids": []string{tid}, "page_size": 1, "pinned": false})
	compare("search", "search?q=示例&limit=1", object{"query": "示例", "limit": 1})
	call("add_bookmark_note", object{"id": bid, "content": "书签备注", "confirm": true})
	compare("get_bookmark", "bookmarks/"+bid, object{"id": bid})
	compare("list_bookmark_notes", "bookmarks/"+bid+"/notes?page_size=2", object{"id": bid, "page_size": 2})
	group := data(t, f.request("POST", "/api/v1/tab-groups", token, object{"title": "示例组", "items": []object{{"title": "标签页", "url": "https://test.example/tab"}}}), 201)["tab_group"].(object)
	item := str(group["items"].([]any)[0].(object)["id"])
	call("add_tab_note", object{"id": item, "content": "标签页备注", "confirm": true})
	compare("list_tab_notes", "tab-groups/items/"+item+"/notes?page_cursor=0", object{"id": item, "page_cursor": "0"})
	compare("list_tab_groups", "tab-groups?page_size=1", object{"page_size": 1})
	if call("delete_bookmark", object{"id": bid, "confirm": true})["message"] != "操作已完成" {
		t.Fatal("删除书签的兼容消息丢失")
	}
	if data(t, f.request("GET", "/api/v1/bookmarks/"+bid, key, nil), 200)["bookmark"].(object)["deleted_at"] == nil || len(call("list_bookmarks", nil)["bookmarks"].([]any)) != 0 {
		t.Fatal("删除书签应移入回收站")
	}
	call("restore_bookmark", object{"id": bid, "confirm": true})
	if len(call("list_bookmarks", nil)["bookmarks"].([]any)) != 1 {
		t.Fatal("书签恢复后应重新可见")
	}
	compare("get_bookmark", "bookmarks/"+bid, object{"id": bid})
	if call("delete_tag", object{"id": tid, "confirm": true})["message"] != "操作已完成" {
		t.Fatal("删除标签的兼容消息丢失")
	}
	check(t, f.request("GET", "/api/v1/tags/"+tid, key, nil), 404)
	for _, d := range plugins.Tools() {
		if !called[d.Name] {
			t.Errorf("未覆盖内置工具 %s", d.Name)
		}
	}
}
