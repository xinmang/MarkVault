package server

import "testing"

// TestSiteMCPConnectionsAdminAndVisibility 覆盖全站 MCP 连接：仅管理员可写、开关控制普通用户可见性、
// 普通用户看不到地址与凭据状态、地址变化清空凭据。
func TestSiteMCPConnectionsAdminAndVisibility(t *testing.T) {
	f := setup(t)
	check(t, f.request("POST", "/api/v1/auth/register", "", object{"username": "owner", "password": "password-123"}), 201)
	login := data(t, f.request("POST", "/api/v1/auth/login", "", object{"username": "owner", "password": "password-123"}), 200)
	owner := str(login["access_token"])
	check(t, f.request("PUT", "/api/v1/settings/auth", owner, object{"registration_enabled": true}), 200)
	member, _ := f.account("member")

	base := "/api/v1/plugins/mcp/site-connections"
	valid := object{"name": "全站工具", "url": "https://mcp.example.com/mcp", "transport": "http", "header": "Authorization", "secret": "Bearer s3cret"}

	check(t, f.request("POST", base, member, valid), 403)
	check(t, f.request("POST", base, owner, object{"name": "x", "url": "http://mcp.example.com/mcp", "transport": "http"}), 400)
	check(t, f.request("POST", base, owner, object{"name": "x", "url": "https://mcp.example.com/mcp", "transport": "ws"}), 400)
	id := str(data(t, f.request("POST", base, owner, valid), 200)["id"])
	if id == "" {
		t.Fatal("保存全站连接未返回 ID")
	}
	check(t, f.request("PUT", base+"/"+id, member, valid), 403)
	check(t, f.request("DELETE", base+"/"+id, member, nil), 403)
	check(t, f.request("POST", base+"/"+id+"/refresh", member, nil), 403)

	list := func(token string) []any {
		connections, _ := data(t, f.request("GET", base, token, nil), 200)["connections"].([]any)
		return connections
	}
	if len(list(member)) != 0 {
		t.Fatal("开关关闭时普通用户不应看到全站连接")
	}
	adminView := list(owner)
	if len(adminView) != 1 || adminView[0].(map[string]any)["hasSecret"] != true {
		t.Fatal("管理员应能看到连接及凭据状态")
	}

	check(t, f.request("PUT", "/api/v1/settings/site", owner, object{"mcp_site_connections_enabled": true}), 200)
	memberView := list(member)
	if len(memberView) != 1 {
		t.Fatal("开关开启后普通用户应看到全站连接")
	}
	c := memberView[0].(map[string]any)
	if c["url"] != "" || c["header"] != "" || c["hasSecret"] != false {
		t.Fatal("普通用户不应看到地址、请求头或凭据状态")
	}

	moved := object{"name": "全站工具", "url": "https://other.example.com/mcp", "transport": "http", "header": "Authorization"}
	check(t, f.request("PUT", base+"/"+id, owner, moved), 200)
	if list(owner)[0].(map[string]any)["hasSecret"] != false {
		t.Fatal("地址变化后应清空旧凭据")
	}

	check(t, f.request("DELETE", base+"/"+id, owner, nil), 200)
	if len(list(owner)) != 0 {
		t.Fatal("删除后连接仍然存在")
	}
}
