package server

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"markvault/internal/config"
	"markvault/internal/plugin"
	"markvault/plugins"
)

func TestPluginChangeIsolationAndRevision(t *testing.T) {
	f := setup(t)
	a, alice := f.account("alice")
	_, bob := f.account("bobby")
	add := func(id string, account object, tool, agent string) {
		t.Helper()
		if _, err := f.db.Exec(`INSERT INTO agent_pending_actions(id,user_id,tool_call_id,tool_name,arguments_json,title,summary,expires_at,plugin_id,agent_id) VALUES(?,?,'call','create_bookmark','{}','创建书签','待确认','2099-01-01',?,?)`, id, account["user"].(object)["id"], tool, agent); err != nil {
			t.Fatal(err)
		}
	}
	for id, account := range map[string]object{"a": alice, "b": bob} {
		add(id, account, "markvault.tools", "markvault.agent")
	}
	add("c", alice, "example.test", "markvault.agent")
	add("d", bob, "markvault.tools", "example.test")
	count := func(want int) {
		t.Helper()
		var n int
		if err := f.db.QueryRow("SELECT COUNT(*) FROM agent_pending_actions").Scan(&n); err != nil || n != want {
			t.Fatalf("待确认数=%d，期望=%d，错误=%v", n, want, err)
		}
	}
	url := "/api/v1/plugins/markvault.palettes"
	initial := data(t, f.request("GET", url, a, nil), 200)
	saved := data(t, f.request("PUT", url, a, object{"enabled": false, "revision": initial["revision"]}), 200)
	if initial["revision"] == saved["revision"] {
		t.Fatal("首次修改没有更新代次")
	}
	check(t, f.request("PUT", url, a, object{"enabled": true, "revision": initial["revision"]}), 409)
	if data(t, f.request("GET", url, a, nil), 200)["enabled"] != false {
		t.Fatal("旧草稿覆盖了新配置")
	}
	count(4)
	check(t, f.request("POST", "/api/v1/plugin-admin/markvault.ocean/disable", a, nil), 200)
	count(4)
	check(t, f.installPlugin(a, pluginZip(t, "1.0.0", []string{}, nil)), 200)
	count(2)
	check(t, f.request("PUT", "/api/v1/plugins/markvault.tools", a, object{"enabled": false}), 200)
	count(1)
	var remaining string
	if err := f.db.QueryRow("SELECT id FROM agent_pending_actions").Scan(&remaining); err != nil || remaining != "b" {
		t.Fatal("其他账号的确认被清除", remaining, err)
	}
}

func TestPluginRollbackUserSnapshots(t *testing.T) {
	f := setup(t)
	a, _ := f.account("alice")
	b, _ := f.account("bobby")
	const url = "/api/v1/plugins/example.test"
	install := func(version string, modes ...string) {
		t.Helper()
		schema := object{"type": "object", "properties": object{"mode": object{"type": "string", "enum": modes}}, "required": []string{"mode"}}
		check(t, f.installPlugin(a, pluginZip(t, version, []string{}, schema)), 200)
	}
	save := func(token, mode string) {
		t.Helper()
		check(t, f.request("PUT", url, token, object{"enabled": true, "config": object{"mode": mode}}), 200)
	}
	get := func(token string) object { return data(t, f.request("GET", url, token, nil), 200) }
	rollback := func() {
		t.Helper()
		check(t, f.request("POST", "/api/v1/plugin-admin/example.test/rollback", a, nil), 200)
	}
	install("1.0.0", "old")
	save(a, "old")
	install("2.0.0", "old", "new")
	save(a, "new")
	save(b, "new")
	rollback()
	if st := get(a); st["config"].(object)["mode"] != "old" || st["status"] != "running" {
		t.Fatal("原账号未恢复快照", st)
	}
	if st := get(b); st["enabled"] != false || st["status"] != "disabled" || len(st["config"].(object)) != 0 || str(st["lastError"]) == "" {
		t.Fatal("无兼容快照的账号必须停用并给出原因", st)
	}
	rollback()
	for _, token := range []string{a, b} {
		if st := get(token); st["config"].(object)["mode"] != "new" || st["enabled"] != (token == a) {
			t.Fatal("再次切换没有恢复配置，或意外启用插件", st)
		}
	}
	check(t, f.request("PUT", url, a, object{"enabled": false}), 200)
	if get(a)["config"].(object)["mode"] != "new" {
		t.Fatal("仅停用不应清除配置")
	}
	check(t, f.request("DELETE", url+"/data", a, nil), 200)
	install("2.0.1", "old", "new")
	check(t, f.request("PUT", url, a, object{"enabled": true}), 400)
}

func TestPluginRemovedPermissionsAndDisable(t *testing.T) {
	f := setup(t)
	a, _ := f.account("alice")
	const url = "/api/v1/plugins/example.test"
	permissions := []string{"storage.read"}
	check(t, f.installPlugin(a, pluginZip(t, "1.0.0", permissions, nil)), 200)
	check(t, f.request("PUT", url, a, object{"enabled": true, "grants": permissions}), 200)
	check(t, f.installPlugin(a, pluginZip(t, "1.0.1", []string{}, nil)), 200)
	state := data(t, f.request("GET", url, a, nil), 200)
	if len(state["grants"].([]any)) != 0 {
		t.Fatal("已移除的权限仍在详情中")
	}
	check(t, f.request("PUT", url, a, object{"enabled": false, "config": state["config"], "grants": state["grants"]}), 200)
	check(t, f.request("PUT", url, a, object{"enabled": true}), 200)
	check(t, f.request("POST", "/api/v1/plugin-admin/example.test/rollback", a, nil), 200)
	if st := data(t, f.request("GET", url, a, nil), 200); st["status"] != "pending-authorization" {
		t.Fatal("回滚不应恢复历史授权", st)
	}
}

func TestPluginMCPChangeOnlyStopsTarget(t *testing.T) {
	f := setup(t)
	a, alice := f.account("alice")
	_, bob := f.account("bobby")
	s := f.handler.(*Server)
	track := func(account object, connection string) context.Context {
		ctx, release := s.pluginRuntime.TrackConnection(t.Context(), account["user"].(object)["id"].(string), "markvault.mcp-client", connection)
		t.Cleanup(release)
		return ctx
	}
	site := track(bob, "mcp-site:shared")
	other := track(alice, "mcp-site:another")
	personal := track(alice, "mcp:shared")
	second := track(bob, "mcp:shared")
	const base = "/api/v1/plugins/mcp/"
	check(t, f.request("PUT", base+"site-connections/shared", a, object{}), 400)
	if site.Err() != nil {
		t.Fatal("无效请求取消了正在运行的连接")
	}
	body := object{"name": "测试", "url": "https://mcp.example.com/mcp", "transport": "http"}
	check(t, f.request("PUT", base+"site-connections/shared", a, body), 200)
	if site.Err() == nil || other.Err() != nil || personal.Err() != nil || second.Err() != nil {
		t.Fatal("全站连接的取消范围错误")
	}
	// 旧的工具刷新结果不能覆盖新配置，也不能关闭新会话。
	old := mcpConnection{ID: "shared", Site: true, Generation: 1}
	check(t, f.request("PUT", base+"site-connections/shared", a, body), 200)
	newer := track(bob, "mcp-site:shared")
	if err := s.updateMCPTools(t.Context(), httptest.NewRequest("GET", "/", nil), old, []object{}); err == nil || newer.Err() != nil {
		t.Fatal("旧刷新结果未被拒绝或新会话被取消")
	}
	check(t, f.request("PUT", base+"connections/shared", a, body), 200)
	if personal.Err() == nil || other.Err() != nil || second.Err() != nil {
		t.Fatal("个人连接的取消范围错误")
	}
}

func TestPluginSessionDependencyCleanup(t *testing.T) {
	path := os.Getenv("MARKVAULT_DENO_PATH")
	if path == "" {
		path, _ = filepath.Abs("../../.data/tools/deno/deno.exe")
	}
	if !plugin.NewRuntime(path).Available() {
		t.Skip("Deno 运行时不可用")
	}
	f := setupConfig(t, func(c *config.Config) { c.DenoPath = path })
	s := f.handler.(*Server)
	a, _ := f.account("alice")
	b, login := f.account("bobby")
	uid := login["user"].(object)["id"].(string)
	r := httptest.NewRequest("GET", "/", nil)
	r = r.WithContext(context.WithValue(r.Context(), authContextKey{}, &principal{UserID: uid}))
	const base = "/api/v1/plugins/"
	echo := plugins.Samples()["examples.echo"]
	check(t, f.installPlugin(a, echo.Archive), 200)
	enable := func(m plugin.Manifest) {
		t.Helper()
		check(t, f.request("PUT", base+m.ID, b, object{"enabled": true, "grants": m.Permissions}), 200)
	}
	enable(echo.Manifest)
	install := func(id, source string, extra ...plugin.Contribution) {
		t.Helper()
		m := plugin.Manifest{ID: id, Name: "主插件", Author: "测试", Version: "1.0.0", API: "1.0.0", Server: "server.js", Permissions: []string{}, Dependencies: map[string]string{"examples.echo": "1.0.0"}, Contributes: []plugin.Contribution{{ID: "run", Kind: "tool", Title: "测试"}}}
		m.Contributes = append(m.Contributes, extra...)
		var buf bytes.Buffer
		z := zip.NewWriter(&buf)
		mw, err := z.Create("manifest.json")
		if err != nil {
			t.Fatal(err)
		}
		if err = json.NewEncoder(mw).Encode(m); err != nil {
			t.Fatal(err)
		}
		js, err := z.Create("server.js")
		if err != nil {
			t.Fatal(err)
		}
		if _, err = js.Write([]byte(source)); err != nil {
			t.Fatal(err)
		}
		if err = z.Close(); err != nil {
			t.Fatal(err)
		}
		check(t, f.installPlugin(a, buf.Bytes()), 200)
		enable(m)
	}
	install("example.broken", `export function activate(){throw new Error('初始化失败')}`)
	install("example.parent", `export function activate(){return {invoke(){return 'ok'}}}`)
	open := func(id string, fail bool) *plugin.Session {
		t.Helper()
		st, err := s.plugins.Get(r.Context(), uid, id)
		if err != nil {
			t.Fatal(err)
		}
		session, err := s.pluginSession(r, st)
		if (err != nil) != fail {
			t.Fatal(id, err)
		}
		return session
	}
	get := func(id string) object { return data(t, f.request("GET", base+id, b, nil), 200) }
	if get("examples.echo")["runtimeStatus"] != "idle" {
		t.Fatal("按需启动前应显示就绪")
	}
	open("example.broken", true)
	u := s.pluginUsers[uid]
	if len(u.sessions) != 0 || u.idle == nil {
		t.Fatal("启动失败后未释放新依赖或未设置空闲回收")
	}
	if get("example.broken")["status"] != "failed" {
		t.Fatal("详情未反映真实失败状态")
	}
	parent := open("example.parent", false)
	dep := u.sessions["examples.echo"]
	open("example.broken", true)
	check(t, f.request("PUT", base+"markvault.palettes", b, object{"enabled": false}), 200)
	check(t, f.request("POST", base+"mcp/site-connections", a, object{}), 400)
	check(t, f.request("POST", "/api/v1/plugin-admin/markvault.ocean/disable", a, nil), 200)
	if !parent.Alive() || dep == nil || !dep.Alive() || open("example.parent", false) != parent {
		t.Fatal("其他插件的失败或无关设置干扰了共享依赖")
	}
	rev := get("example.parent")["revision"]
	enable(echo.Manifest)
	if dep.Alive() || parent.Alive() || get("example.parent")["revision"] == rev {
		t.Fatal("依赖变化没有清理使用者并更新其代次")
	}
	next := open("example.parent", false)
	if next == parent || !next.Alive() {
		t.Fatal("未按新快照重新启动")
	}
	// 新主题间接停用旧主题。两者共享的工具依赖仍由其他使用者持有。
	install("example.theme", `export function activate(){return {invoke(){return 'ok'}}}`, plugin.Contribution{ID: "theme", Kind: "theme", Title: "主题"})
	theme := open("example.theme", false)
	check(t, f.installPlugin(a, pluginZip(t, "1.0.0", []string{}, nil)), 200)
	check(t, f.request("PUT", base+"example.test", b, object{"enabled": true}), 200)
	if theme.Alive() || get("example.theme")["enabled"] != false || !next.Alive() || !u.sessions["examples.echo"].Alive() {
		t.Fatal("切换互斥主题没有按需清理会话")
	}
}
