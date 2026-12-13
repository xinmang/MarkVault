package server

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"markvault/internal/auth"
	"markvault/internal/config"
)

// 使用真实的 Streamable HTTP 会话，分别控制通知、断流和下一次发现的结果。
type mcpWatchRemote struct {
	streams                     chan chan bool
	hold                        chan struct{}
	onClose                     func(context.Context)
	lists, opens, closes, calls atomic.Int32
	version                     atomic.Int32
}

func (m *mcpWatchRemote) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case "GET":
		changes := make(chan bool)
		w.Header().Set("Content-Type", "text/event-stream")
		w.(http.Flusher).Flush()
		select {
		case m.streams <- changes:
		case <-r.Context().Done():
			return
		}
		for {
			select {
			case notify := <-changes:
				if !notify {
					return
				}
				fmt.Fprint(w, "data: {\"jsonrpc\":\"2.0\",\"method\":\"notifications/tools/list_changed\"}\n\n")
				w.(http.Flusher).Flush()
			case <-r.Context().Done():
				return
			}
		}
	case "DELETE":
		if m.onClose != nil {
			m.onClose(r.Context())
		}
		m.closes.Add(1)
		w.WriteHeader(204)
		return
	}
	var msg object
	if json.NewDecoder(r.Body).Decode(&msg) != nil {
		w.WriteHeader(400)
		return
	}
	result := object{}
	switch msg["method"] {
	case "initialize":
		w.Header().Set("Mcp-Session-Id", fmt.Sprint(m.opens.Add(1)))
	case "notifications/initialized":
		w.WriteHeader(202)
		return
	case "tools/list":
		result["tools"] = m.tools()
		m.lists.Add(1)
		if m.hold != nil {
			select {
			case <-m.hold:
			case <-r.Context().Done():
				return
			}
		}
	default:
		m.calls.Add(1)
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(object{"jsonrpc": "2.0", "id": msg["id"], "result": result})
}

func (m *mcpWatchRemote) tools() []object {
	return []object{{"name": "chosen", "description": fmt.Sprint(m.version.Load()), "inputSchema": object{"type": "object"}}, {"name": "hidden", "inputSchema": object{"type": "object"}}}
}

func (m *mcpWatchRemote) stream(t *testing.T) func(bool) {
	t.Helper()
	select {
	case ch := <-m.streams:
		return func(notify bool) {
			t.Helper()
			select {
			case ch <- notify:
			case <-time.After(3 * time.Second):
				t.Fatal("原有订阅已断开")
			}
		}
	case <-time.After(5 * time.Second):
		t.Fatal("未收到 MCP 订阅")
	}
	return nil
}

func awaitMCPWatch(t *testing.T, condition func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !condition() {
		if time.Now().After(deadline) {
			t.Fatal("等待 MCP 状态变化超时")
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func mcpWatchCount(s *Server) int {
	s.lifecycleMu.Lock()
	defer s.lifecycleMu.Unlock()
	return len(s.mcpWatches)
}

const siteWatchPath = "/api/v1/plugins/mcp/site-connections"

func setupMCPWatch(t *testing.T, configure ...func(*fixture, *mcpWatchRemote, *mcpWatchRemote)) (*fixture, *mcpWatchRemote, *mcpWatchRemote) {
	t.Helper()
	site := &mcpWatchRemote{streams: make(chan chan bool, 8)}
	personal := &mcpWatchRemote{streams: make(chan chan bool, 8)}
	mux := http.NewServeMux()
	mux.Handle("/site", site)
	mux.Handle("/personal", personal)
	upstream := httptest.NewUnstartedServer(mux)
	t.Cleanup(upstream.Close)
	// 仅向测试库写入本地地址，生产配置接口仍要求 HTTPS。
	f := setupConfig(t, func(c *config.Config) { c.PluginPrivateTargets = "http://" + upstream.Listener.Addr().String() })
	// 在启动 HTTP 处理协程前完成回调和通道配置。运行期间只通过通道与原子变量通信。
	for _, init := range configure {
		init(f, site, personal)
	}
	upstream.Start()
	if _, err := f.db.Exec(`INSERT INTO plugin_site_mcp_connections(id,name,url,transport,tools,selected,auto_approved) VALUES('shared','全站',?,'http',?,'["chosen"]','["chosen"]')`, upstream.URL+"/site", mustJSON(site.tools())); err != nil {
		t.Fatal(err)
	}
	return f, site, personal
}

func TestSiteMCPWatchNotifyReconnect(t *testing.T) {
	f, remote, _ := setupMCPWatch(t)
	s := f.handler.(*Server)
	owner, _ := f.account("alice")
	member, login := f.account("bobby")
	uid := str(login["user"].(object)["id"])
	claims, err := auth.Verify(member, s.config.JWTSecret)
	if err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequestWithContext(context.WithValue(t.Context(), authContextKey{}, &principal{UserID: uid, Token: member, Claims: claims}), "GET", "/", nil)
	check(t, f.request("GET", siteWatchPath, owner, nil), 200)
	if mcpWatchCount(s) != 0 {
		t.Fatal("关闭开关时管理员查看连接触发了订阅")
	}
	check(t, f.request("PUT", "/api/v1/settings/site", owner, object{"mcp_site_connections_enabled": true}), 200)
	check(t, f.request("GET", siteWatchPath, owner, nil), 200)
	stream := remote.stream(t)
	check(t, f.request("GET", siteWatchPath, member, nil), 200)
	tools, err := s.externalTools(r)
	if err != nil || len(tools) != 1 || tools[0].Write || tools[0].Name != pluginToolName(siteMCPPrefix+"shared", "chosen") {
		t.Fatalf("选择或免确认异常: %+v, %v", tools, err)
	}
	old := tools[0].Revision
	state := func() mcpConnection {
		list, err := s.siteMCPConnections(r, false)
		if err != nil || len(list) != 1 {
			t.Fatalf("读取连接失败: %v", err)
		}
		return list[0]
	}
	initial := state()
	stream(true)
	awaitMCPWatch(t, func() bool { return remote.lists.Load() >= 2 })
	// 等第二条通知被消费，可以确认上一轮未发生变化的发现已处理完毕。
	stream(true)
	awaitMCPWatch(t, func() bool { return remote.lists.Load() >= 3 })
	if c := state(); c.Generation != 1 || len(c.AutoApproved) != 1 || remote.opens.Load() != 1 {
		t.Fatal("重复发现改变了批准或建立了重复会话", c)
	}
	check(t, f.request("PUT", "/api/v1/plugins/markvault.mcp-client", owner, object{"enabled": false}), 200)
	remote.version.Store(1)
	stream(true)
	awaitMCPWatch(t, func() bool { return state().Generation == 2 })
	if c := state(); len(c.AutoApproved) != 0 || mustJSON(c.Selected) != `["chosen"]` || mustJSON(c.Tools) != mustJSON(remote.tools()) {
		t.Fatal("变更回写错误", c)
	}
	if s.saveMCPTools(t.Context(), r, initial, initial.Tools, true) == nil {
		t.Fatal("旧代次覆盖了新工具")
	}
	if _, err := s.executeExternalTool(r, tools[0].Name, object{}, old); err == nil {
		t.Fatal("旧确认仍有效")
	}
	remote.version.Store(2)
	stream(true)
	awaitMCPWatch(t, func() bool { return state().Generation == 3 })
	remote.version.Store(3)
	stream(false)
	remote.stream(t)
	awaitMCPWatch(t, func() bool { return state().Generation == 4 })
	if remote.opens.Load() != 2 || remote.closes.Load() != 1 || remote.calls.Load() != 0 {
		t.Fatal("重连未释放旧会话、重复订阅或重放了调用")
	}
	check(t, f.request("PUT", "/api/v1/plugins/markvault.mcp-client", member, object{"enabled": false}), 200)
	if remote.closes.Load() != 2 {
		t.Fatal("最后一名订阅者停用插件后未关闭会话")
	}
	check(t, f.request("GET", siteWatchPath, owner, nil), 200)
	if mcpWatchCount(s) != 0 {
		t.Fatal("已停用插件仍能启动订阅")
	}
}

func TestSiteMCPWatchLifecycleIsolation(t *testing.T) {
	f, site, personal := setupMCPWatch(t)
	s := f.handler.(*Server)
	owner, login := f.account("alice")
	uid := str(login["user"].(object)["id"])
	if _, err := f.db.Exec(`INSERT INTO plugin_mcp_connections(user_id,id,name,url,transport) VALUES(?,'shared','个人',?,'http')`, uid, s.config.PluginPrivateTargets+"/personal"); err != nil {
		t.Fatal(err)
	}
	check(t, f.request("GET", "/api/v1/plugins/mcp/connections", owner, nil), 200)
	changePersonal := personal.stream(t)
	const path = siteWatchPath + "/shared"
	// 关闭时仍允许管理员手动发现，但不维持后台会话。
	check(t, f.request("POST", path+"/refresh", owner, nil), 200)
	if site.opens.Load() != 1 || site.closes.Load() != 1 {
		t.Fatal("手动刷新会话没有释放")
	}
	toggle := func(enabled bool) {
		check(t, f.request("PUT", "/api/v1/settings/site", owner, object{"mcp_site_connections_enabled": enabled}), 200)
	}
	toggle(true)
	check(t, f.request("GET", siteWatchPath, owner, nil), 200)
	site.stream(t)
	check(t, f.request("PUT", path, owner, object{}), 400)
	if site.closes.Load() != 1 {
		t.Fatal("无效更新中止了订阅")
	}
	check(t, f.request("POST", path+"/refresh", owner, nil), 200)
	site.stream(t)
	if site.closes.Load() != 3 || site.opens.Load() != 4 {
		t.Fatal("手动刷新后未替换原订阅")
	}
	var gen int
	var approved string
	if err := f.db.QueryRow(`SELECT generation,auto_approved FROM plugin_site_mcp_connections WHERE id='shared'`).Scan(&gen, &approved); err != nil || gen != 3 || approved != "[]" {
		t.Fatal("手动刷新应使旧确认失效", err, gen, approved)
	}
	inFlight, releaseSite := s.pluginRuntime.TrackConnection(t.Context(), uid, "markvault.mcp-client", "mcp-site:shared")
	defer releaseSite()
	local, releaseLocal := s.pluginRuntime.TrackConnection(t.Context(), uid, "markvault.mcp-client", "mcp:shared")
	defer releaseLocal()
	toggle(false)
	if inFlight.Err() == nil || local.Err() != nil || site.closes.Load() != 4 || personal.closes.Load() != 0 {
		t.Fatal("关闭开关影响了个人连接或未清理全站连接")
	}
	toggle(true)
	check(t, f.request("GET", siteWatchPath, owner, nil), 200)
	site.stream(t)
	check(t, f.request("DELETE", path, owner, nil), 200)
	if site.closes.Load() != 5 || personal.closes.Load() != 0 {
		t.Fatal("删除连接没有按命名空间清理")
	}
	personal.version.Store(2)
	changePersonal(true)
	awaitMCPWatch(t, func() bool {
		var tools string
		return f.db.QueryRow(`SELECT tools FROM plugin_mcp_connections WHERE id='shared' AND user_id=?`, uid).Scan(&tools) == nil && tools == mustJSON(personal.tools())
	})
	if err := s.Close(); err != nil || personal.closes.Load() != 1 || local.Err() == nil {
		t.Fatal("服务关闭未回收个人连接", err)
	}
}

func TestSiteMCPWatchLogoutAndShutdown(t *testing.T) {
	f, site, _ := setupMCPWatch(t)
	s := f.handler.(*Server)
	owner, login := f.account("alice")
	member, _ := f.account("bobby")
	check(t, f.request("PUT", "/api/v1/settings/site", owner, object{"mcp_site_connections_enabled": true}), 200)
	check(t, f.request("GET", siteWatchPath, owner, nil), 200)
	stream := site.stream(t)
	check(t, f.request("GET", siteWatchPath, member, nil), 200)
	check(t, f.request("POST", "/api/v1/auth/logout", owner, object{"refresh_token": login["refresh_token"]}), 204)

	site.version.Store(1)
	stream(true)
	awaitMCPWatch(t, func() bool {
		var raw string
		return f.db.QueryRow(`SELECT tools FROM plugin_site_mcp_connections WHERE id='shared'`).Scan(&raw) == nil && raw == mustJSON(site.tools())
	})
	if err := s.Close(); err != nil || site.opens.Load() != 1 || site.closes.Load() != 1 {
		t.Fatal("服务退出时未回收共享会话", err)
	}
	// 关闭开始前已通过认证的请求可能稍后才进入订阅步骤。
	check(t, f.request("GET", siteWatchPath, member, nil), 200)
	s.lifecycleMu.Lock()
	defer s.lifecycleMu.Unlock()
	if len(s.mcpWatches) != 0 {
		t.Fatal("服务关闭后重新建立了订阅")
	}
}

// 在工具发现途中撤销登录或关停全站连接，即使远端返回了新定义也不能写入。
func TestSiteMCPWatchLateDiscovery(t *testing.T) {
	for _, action := range []string{"logout", "disable", "update"} {
		t.Run(action, func(t *testing.T) {
			f, site, _ := setupMCPWatch(t, func(_ *fixture, site, _ *mcpWatchRemote) {
				site.hold = make(chan struct{})
			})
			s := f.handler.(*Server)
			owner, login := f.account("alice")
			site.version.Store(1)
			check(t, f.request("PUT", "/api/v1/settings/site", owner, object{"mcp_site_connections_enabled": true}), 200)
			check(t, f.request("GET", siteWatchPath, owner, nil), 200)
			site.stream(t)
			awaitMCPWatch(t, func() bool { return site.lists.Load() == 1 })
			s.lifecycleMu.Lock()
			watch := s.mcpWatches["/shared"]
			s.lifecycleMu.Unlock()
			expected := 1
			switch action {
			case "logout":
				check(t, f.request("POST", "/api/v1/auth/logout", owner, object{"refresh_token": login["refresh_token"]}), 204)
			case "disable":
				check(t, f.request("PUT", "/api/v1/settings/site", owner, object{"mcp_site_connections_enabled": false}), 200)
			case "update":
				// 新目标在本机测试端口上使用不同的传输协议，旧会话必须立即关闭。
				target := "https" + s.config.PluginPrivateTargets[len("http"):] + "/site"
				check(t, f.request("PUT", siteWatchPath+"/shared", owner, object{"name": "更新", "url": target, "transport": "http"}), 200)
				expected = 2
			}
			close(site.hold)
			select {
			case <-watch.done:
			case <-time.After(3 * time.Second):
				t.Fatal("旧订阅没有退出")
			}
			var gen int
			var raw string
			if err := f.db.QueryRow(`SELECT generation,tools FROM plugin_site_mcp_connections WHERE id='shared'`).Scan(&gen, &raw); err != nil || gen != expected || raw == mustJSON(site.tools()) || site.closes.Load() != 1 {
				t.Fatal("过期发现写回或会话未释放", err, gen, raw, site.closes.Load())
			}
		})
	}
}

func TestSiteMCPWatchLogoutPerSession(t *testing.T) {
	f, site, personal := setupMCPWatch(t)
	s := f.handler.(*Server)
	token, first := f.account("alice")
	uid := str(first["user"].(object)["id"])
	if _, err := f.db.Exec(`INSERT INTO plugin_mcp_connections(user_id,id,name,url,transport) VALUES(?,'shared','个人',?,'http')`, uid, s.config.PluginPrivateTargets+"/personal"); err != nil {
		t.Fatal(err)
	}
	check(t, f.request("PUT", "/api/v1/settings/site", token, object{"mcp_site_connections_enabled": true}), 200)
	login := func() object {
		return data(t, f.request("POST", "/api/v1/auth/login", "", object{"username": "alice", "password": "password-123"}), 200)
	}
	subscribe := func(session object) {
		for _, path := range []string{siteWatchPath, "/api/v1/plugins/mcp/connections"} {
			check(t, f.request("GET", path, str(session["access_token"]), nil), 200)
		}
	}
	logout := func(session object, all bool) {
		check(t, f.request("POST", "/api/v1/auth/logout", str(session["access_token"]), object{"refresh_token": session["refresh_token"], "revoke_all": all}), 204)
	}
	count := func(want int) {
		t.Helper()
		s.lifecycleMu.Lock()
		defer s.lifecycleMu.Unlock()
		for _, key := range []string{"/shared", uid + "/shared"} {
			watch := s.mcpWatches[key]
			got := 0
			if watch != nil {
				got = len(watch.sources)
			}
			if got != want {
				t.Fatalf("连接 %s 授权来源数为 %d，预期 %d", key, got, want)
			}
		}
	}
	subscribe(first)
	site.stream(t)
	personal.stream(t)
	second := login()
	subscribe(second)
	subscribe(second)
	count(2)
	logout(second, false)
	count(1)
	if site.closes.Load() != 0 || personal.closes.Load() != 0 {
		t.Fatal("退出单个会话误停了共享订阅")
	}
	logout(first, false)
	count(0)
	if site.closes.Load() != 1 || personal.closes.Load() != 1 {
		t.Fatal("最后一个登录会话退出后未同步清理")
	}
	third, fourth := login(), login()
	subscribe(third)
	subscribe(fourth)
	site.stream(t)
	personal.stream(t)
	count(2)
	logout(third, true)
	count(0)
	if site.closes.Load() != 2 || personal.closes.Load() != 2 {
		t.Fatal("全量退出后账号仍保留订阅")
	}
}

func TestSiteMCPWatchAPIKeyAuthorization(t *testing.T) {
	f, site, _ := setupMCPWatch(t)
	s := f.handler.(*Server)
	token, login := f.account("alice")
	check(t, f.request("PUT", "/api/v1/settings/site", token, object{"mcp_site_connections_enabled": true}), 200)
	key := data(t, f.request("POST", "/api/v1/settings/api-keys", token, object{"name": "订阅测试", "permissions": []string{"bookmarks.read"}}), 201)
	list := func() {
		check(t, f.request("POST", "/api/mcp", str(key["key"]), object{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}), 200)
	}
	list()
	if mcpWatchCount(s) != 0 || site.opens.Load() != 0 || site.lists.Load() != 0 {
		t.Fatal("未获工具授权的 API Key 启动了全站订阅")
	}
	name := pluginToolName(siteMCPPrefix+"shared", "chosen")
	check(t, f.request("PUT", "/api/v1/plugins/markvault.mcp-client/exposure", token, object{"tools": []string{name}, "keyIds": []string{str(key["id"])}}), 200)
	// 保存授权时会释放列举候选工具所用的会话，下面只操作重新建立的流。
	for len(site.streams) > 0 {
		<-site.streams
	}
	check(t, f.request("GET", siteWatchPath, token, nil), 200)
	site.stream(t)
	list()
	check(t, f.request("POST", "/api/v1/auth/logout", token, object{"refresh_token": login["refresh_token"], "revoke_all": true}), 204)
	s.lifecycleMu.Lock()
	watch := s.mcpWatches["/shared"]
	onlyKey := watch != nil && len(watch.sources) == 1
	s.lifecycleMu.Unlock()
	if !onlyKey {
		t.Fatal("注销登录时未保留独立授权的 API Key")
	}
	next := data(t, f.request("POST", "/api/v1/auth/login", "", object{"username": "alice", "password": "password-123"}), 200)
	check(t, f.request("DELETE", "/api/v1/settings/api-keys/"+str(key["id"]), str(next["access_token"]), nil), 204)
	select {
	case <-watch.done:
	default:
		t.Fatal("撤销 API Key 后仍在订阅")
	}
}

func TestSiteMCPWatchKeyChanges(t *testing.T) {
	for _, tc := range []struct {
		name, method, suffix string
		body                 object
		status               int
	}{
		{"permissions", "PATCH", "", object{"permissions": []string{"bookmarks.read"}}, 200},
		{"template", "PATCH", "", object{"template": "FULL"}, 200},
		{"revoke", "DELETE", "", nil, 204},
		{"delete", "DELETE", "?hard=true", nil, 204},
	} {
		t.Run(tc.name, func(t *testing.T) {
			// 关闭远端会话时应已释放 SQLite 写连接。
			dbWrite := make(chan error, 1)
			f, site, personal := setupMCPWatch(t, func(f *fixture, _, personal *mcpWatchRemote) {
				personal.onClose = func(ctx context.Context) {
					ctx, cancel := context.WithTimeout(ctx, 500*time.Millisecond)
					defer cancel()
					_, err := f.db.ExecContext(ctx, "UPDATE site_settings SET updated_at=updated_at WHERE id=1")
					dbWrite <- err
				}
			})
			s := f.handler.(*Server)
			token, login := f.account("alice")
			uid := str(login["user"].(object)["id"])
			member, _ := f.account("bobby")
			if _, err := f.db.Exec(`INSERT INTO plugin_mcp_connections(user_id,id,name,url,transport,tools,selected) VALUES(?,'shared','个人',?,'http',?,'["chosen"]')`, uid, s.config.PluginPrivateTargets+"/personal", mustJSON(personal.tools())); err != nil {
				t.Fatal(err)
			}
			check(t, f.request("PUT", "/api/v1/settings/site", token, object{"mcp_site_connections_enabled": true}), 200)
			const keys = "/api/v1/settings/api-keys"
			issue := func(name string) object {
				return data(t, f.request("POST", keys, token, object{"name": name, "template": "READ_ONLY"}), 201)
			}
			key, other := issue("目标"), issue("保留")
			kid := str(key["id"])
			path := keys + "/" + kid
			siteTool := pluginToolName(siteMCPPrefix+"shared", "chosen")
			localTool := pluginToolName("mcp:shared", "chosen")
			check(t, f.request("PUT", "/api/v1/plugins/markvault.mcp-client/exposure", token, object{"tools": []string{siteTool, localTool}, "keyIds": []string{kid}}), 200)
			// 另一把密钥只获全站工具权限，个人连接仅由目标密钥维持。
			if _, err := f.db.Exec(`UPDATE api_keys SET permissions=? WHERE id=?`, mustJSON([]string{"plugins.tool." + siteTool}), other["id"]); err != nil {
				t.Fatal(err)
			}
			list := func(k object) {
				check(t, f.request("POST", "/api/mcp", str(k["key"]), object{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}), 200)
			}
			list(other)
			check(t, f.request("GET", siteWatchPath, member, nil), 200)
			check(t, f.request("GET", siteWatchPath, token, nil), 200)
			opens, lists := personal.opens.Load(), personal.lists.Load()
			list(key)
			awaitMCPWatch(t, func() bool {
				return personal.lists.Load() > lists && site.lists.Load() > 0 && site.opens.Load() > site.closes.Load()
			})
			s.lifecycleMu.Lock()
			shared, local := s.mcpWatches["/shared"], s.mcpWatches[uid+"/shared"]
			s.lifecycleMu.Unlock()
			source := mcpSubscriber{user: uid, apiKeyID: kid}
			assertShared := func(want bool) {
				t.Helper()
				s.lifecycleMu.Lock()
				defer s.lifecycleMu.Unlock()
				_, present := shared.sources[source]
				_, retained := shared.sources[mcpSubscriber{user: uid, apiKeyID: str(other["id"])}]
				expected := 3
				if want {
					expected++
				}
				if s.mcpWatches["/shared"] != shared || !retained || present != want || len(shared.sources) != expected {
					t.Fatal("全站订阅未按账号和密钥隔离", len(shared.sources))
				}
			}
			check(t, f.request("PATCH", path, token, object{"name": "改名"}), 200)
			check(t, f.request("PATCH", path, token, object{"permissions": []string{}}), 400)
			check(t, f.request("DELETE", path, member, nil), 404)
			assertShared(true)
			check(t, f.request(tc.method, path+tc.suffix, token, tc.body), tc.status)
			assertShared(false)
			select {
			case <-local.done:
			default:
				t.Fatal("写请求返回时个人订阅尚未关闭")
			}
			if personal.opens.Load() != opens+1 || personal.closes.Load() != opens+1 {
				t.Fatal("个人会话未按预期关闭")
			}
			select {
			case err := <-dbWrite:
				if err != nil {
					t.Fatal("等待远端关闭时 SQLite 仍被占用", err)
				}
			default:
				t.Fatal("未执行远端关闭时的数据库检查")
			}
			if tc.method == "PATCH" {
				list(key)
				assertShared(false)
				// 模拟权限修改前已通过认证、随后才开始枚举工具的请求。
				old := &principal{UserID: uid, APIKeyID: kid, Permissions: []string{"plugins.tool." + localTool, "plugins.tool." + siteTool}}
				r := httptest.NewRequestWithContext(context.WithValue(t.Context(), authContextKey{}, old), "GET", "/", nil)
				if _, err := s.externalTools(r); err != nil {
					t.Fatal(err)
				}
				assertShared(false)
				if mcpWatchCount(s) != 1 {
					t.Fatal("旧请求重新注册了个人订阅")
				}
				if personal.opens.Load() != opens+1 || personal.lists.Load() != lists+1 {
					t.Fatal("权限被撤下后仍触发个人连接发现")
				}
			}
		})
	}
}
