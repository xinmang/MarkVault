package server

import "testing"

// TestSiteMCPConnectionsSwitch 覆盖全站 MCP 连接开关：默认关闭、仅管理员可改、类型校验、
// 恢复品牌默认值不影响开关，以及匿名站点接口不暴露该开关。
func TestSiteMCPConnectionsSwitch(t *testing.T) {
	f := setup(t)
	check(t, f.request("POST", "/api/v1/auth/register", "", object{"username": "owner", "password": "password-123"}), 201)
	login := data(t, f.request("POST", "/api/v1/auth/login", "", object{"username": "owner", "password": "password-123"}), 200)
	owner := str(login["access_token"])
	check(t, f.request("PUT", "/api/v1/settings/auth", owner, object{"registration_enabled": true}), 200)
	member, _ := f.account("member")

	enabled := func() any {
		return data(t, f.request("GET", "/api/v1/settings/site", owner, nil), 200)["mcp_site_connections_enabled"]
	}
	if enabled() != false {
		t.Fatal("全站 MCP 连接开关默认应关闭")
	}

	check(t, f.request("PUT", "/api/v1/settings/site", owner, object{"mcp_site_connections_enabled": "true"}), 400)
	check(t, f.request("PUT", "/api/v1/settings/site", owner, object{"mcp_site_connections_enabled": 1}), 400)
	check(t, f.request("PUT", "/api/v1/settings/site", member, object{"mcp_site_connections_enabled": true}), 403)
	if enabled() != false {
		t.Fatal("非法请求或普通成员改动了开关")
	}

	check(t, f.request("PUT", "/api/v1/settings/site", owner, object{"mcp_site_connections_enabled": true}), 200)
	if enabled() != true {
		t.Fatal("管理员开启开关未生效")
	}

	check(t, f.request("PUT", "/api/v1/settings/site", owner, object{"site_name": "改名站点"}), 200)
	check(t, f.request("PUT", "/api/v1/settings/site", owner, object{"reset_defaults": true}), 200)
	if enabled() != true {
		t.Fatal("恢复品牌默认值不应关闭全站 MCP 连接")
	}
	check(t, f.request("PUT", "/api/v1/settings/site", owner, object{"reset_defaults": true, "mcp_site_connections_enabled": false}), 200)
	if enabled() != false {
		t.Fatal("与恢复默认同时提交的开关值未生效")
	}

	public := data(t, f.request("GET", "/api/v1/site", "", nil), 200)
	if _, ok := public["mcp_site_connections_enabled"]; ok {
		t.Fatal("匿名站点接口不应返回 MCP 开关")
	}
	if _, ok := public["site"].(map[string]any)["mcp_site_connections_enabled"]; ok {
		t.Fatal("匿名品牌信息不应包含 MCP 开关")
	}
}
