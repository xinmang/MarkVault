package server

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"markvault/internal/auth"
	"markvault/internal/plugin"
)

func TestPluginIdleDeadline(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s := &Server{}
		for i := range 64 {
			id := strconv.Itoa(i)
			u := s.lockPluginUser(id, true)
			s.resetPluginIdle(id, u)
			u.mu.Unlock()
		}
		time.Sleep(4 * time.Minute)
		u := s.lockPluginUser("0", false)
		generation := u.idleGeneration
		s.resetPluginIdle("0", u)
		u.mu.Unlock()
		// 模拟旧回调在定时器更新后才拿到账号锁。
		s.expirePluginUser("0", u, generation)
		// 虚拟时间推进不代替互斥同步。按回收路径的锁顺序读取定时器和账号索引。
		snapshot := func() (int, *userPlugins, bool) {
			u.mu.Lock()
			defer u.mu.Unlock()
			s.lifecycleMu.Lock()
			defer s.lifecycleMu.Unlock()
			return len(s.pluginUsers), s.pluginUsers["0"], u.idle != nil
		}
		time.Sleep(time.Minute)
		synctest.Wait()
		if count, current, active := snapshot(); count != 1 || current != u || !active {
			t.Fatal("空闲账号未全部移除，或误删了已续期账号")
		}
		time.Sleep(4 * time.Minute)
		synctest.Wait()
		if count, _, active := snapshot(); count != 0 || active {
			t.Fatal("续期后没有按新期限回收")
		}
	})
}

func idlePluginFixture(t *testing.T, code string) (*fixture, object, *http.Request, plugin.State) {
	t.Helper()
	f := lifecycleFixture(t)
	token, login := f.account("alice")
	p := lifecyclePackage(t, "1.0.0", code)
	check(t, f.installPlugin(token, p.Archive), 200)
	r, st := idlePluginAccount(t, f, token, p.Manifest)
	return f, login, r, st
}

func idlePluginAccount(t *testing.T, f *fixture, token string, m plugin.Manifest) (*http.Request, plugin.State) {
	t.Helper()
	s := f.handler.(*Server)
	check(t, f.request("PUT", "/api/v1/plugins/"+m.ID, token, object{"enabled": true, "grants": m.Permissions}), 200)
	r := idlePluginRequest(t, s, token)
	st, err := s.plugins.Get(t.Context(), userID(r), m.ID)
	if err != nil {
		t.Fatal(err)
	}
	return r, st
}

func idlePluginRequest(t *testing.T, s *Server, token string) *http.Request {
	t.Helper()
	claims, err := auth.Verify(token, s.config.JWTSecret)
	if err != nil {
		t.Fatal(err)
	}
	p := &principal{UserID: claims.Subject, Token: token, Claims: claims}
	return httptest.NewRequestWithContext(context.WithValue(t.Context(), authContextKey{}, p), "GET", "/", nil)
}

func TestPluginIdleFailedStart(t *testing.T) {
	f, _, r, st := idlePluginFixture(t, `export function activate(){throw new Error('启动失败')}`)
	s := f.handler.(*Server)
	uid := userID(r)
	stale := st
	stale.Revision += "-stale"
	if _, err := s.pluginSession(r, stale); err == nil || len(s.pluginUsers) != 0 {
		t.Fatal("状态校验失败残留账号", err)
	}
	ctx, cancel := context.WithCancel(r.Context())
	cancel()
	if _, err := s.pluginSession(r.WithContext(ctx), st); err == nil || len(s.pluginUsers) != 0 {
		t.Fatal("读取取消残留账号", err)
	}
	if _, err := s.pluginSession(r, st); err == nil {
		t.Fatal("预期启动失败")
	}
	u := s.pluginUsers[uid]
	if u == nil || u.idle == nil || u.failed[st.Manifest.ID] != st.Revision {
		t.Fatal("启动失败未保留临时失败状态")
	}
	s.expirePluginUser(uid, u, u.idleGeneration)
	list := []plugin.State{st}
	s.pluginRuntimeStates(uid, list)
	if len(s.pluginUsers) != 0 || u.registry != nil || u.failed != nil || list[0].RuntimeStatus != "idle" {
		t.Fatal("失败状态未随空闲宿主释放")
	}
}

func TestPluginIdleConcurrentReopen(t *testing.T) {
	f, _, r, st := idlePluginFixture(t, `export function activate(){return {invoke(){return 'ok'}}}`)
	s := f.handler.(*Server)
	uid := userID(r)
	token, _ := f.account("bobby")
	b, bst := idlePluginAccount(t, f, token, st.Manifest)
	other, err := s.pluginSession(b, bst)
	if err != nil {
		t.Fatal(err)
	}
	first, err := s.pluginSession(r, st)
	if err != nil {
		t.Fatal(err)
	}
	u := s.pluginUsers[uid]
	generation := u.idleGeneration
	// 不论先续期还是先回收，所有请求都必须返回索引中同一个存活会话。
	var wg sync.WaitGroup
	start := make(chan struct{})
	wg.Go(func() { <-start; s.expirePluginUser(uid, u, generation) })
	var sessions [8]*plugin.Session
	for i := range sessions {
		wg.Go(func() {
			<-start
			session, err := s.pluginSession(r, st)
			if err != nil {
				t.Error(err)
				return
			}
			sessions[i] = session
		})
	}
	close(start)
	wg.Wait()
	current := s.pluginUsers[uid]
	for _, session := range sessions {
		if session == nil || !session.Alive() || current == nil || current.sessions[st.Manifest.ID] != session {
			t.Fatal("并发调用复用了已脱离索引的宿主")
		}
	}
	s.expirePluginUser(uid, u, generation)
	if !sessions[0].Alive() {
		t.Fatal("旧回调误关已续期会话")
	}
	s.expirePluginUser(uid, current, current.idleGeneration)
	if first.Alive() || sessions[0].Alive() || len(s.pluginUsers) != 1 || !other.Alive() {
		t.Fatal("空闲清理范围错误")
	}
	next, err := s.pluginSession(r, st)
	if err != nil {
		t.Fatal(err)
	}
	s.expirePluginUser(uid, u, generation)
	if !next.Alive() || s.pluginUsers[uid] == nil {
		t.Fatal("旧宿主的回调误删重建会话")
	}
	s.stopPlugins(uid, st.Manifest.ID)
	if next.Alive() || s.pluginUsers[uid] != nil || !other.Alive() {
		t.Fatal("注销最后一个插件未正确回收")
	}
	if _, err := s.pluginSession(r, st); err != nil {
		t.Fatal(err)
	}
	s.stopPlugins(uid, "")
	if len(s.pluginUsers) != 1 || !other.Alive() {
		t.Fatal("账号级清理范围错误")
	}
	if err := s.Close(); err != nil || other.Alive() || len(s.pluginUsers) != 0 {
		t.Fatal("服务关闭残留宿主", err)
	}
	if _, err := s.pluginSession(r, st); err == nil || len(s.pluginUsers) != 0 {
		t.Fatal("服务关闭后仍可创建脚本宿主", err)
	}
}

func TestPluginIdleLogout(t *testing.T) {
	f, first, r, st := idlePluginFixture(t, `export function activate(){return {invoke(){return 'ok'}}}`)
	s := f.handler.(*Server)
	login := func() object {
		return data(t, f.request("POST", "/api/v1/auth/login", "", object{"username": "alice", "password": "password-123"}), 200)
	}
	logout := func(account object, all bool) {
		t.Helper()
		check(t, f.request("POST", "/api/v1/auth/logout", str(account["access_token"]), object{"refresh_token": account["refresh_token"], "revoke_all": all}), 204)
	}
	open := func(account object) *plugin.Session {
		t.Helper()
		session, err := s.pluginSession(idlePluginRequest(t, s, str(account["access_token"])), st)
		if err != nil {
			t.Fatal(err)
		}
		return session
	}
	session := open(first)
	u := s.pluginUsers[userID(r)]
	// 持续活跃的宿主也必须逐出已过期的记录，不能依赖空闲计时器。
	u.logins["expired"] = pluginLogin{expires: time.Now().Add(-time.Minute)}
	if open(first) != session || len(u.logins) != 1 {
		t.Fatal("重复调用没有清除过期登录或重复记录了当前登录")
	}
	second := login()
	if open(second) != session {
		t.Fatal("同账号未复用宿主")
	}
	check(t, f.request("POST", "/api/v1/auth/logout", who(r).Token, object{}), 400)
	logout(second, false)
	if !session.Alive() {
		t.Fatal("注销一个登录误关其他会话")
	}
	u.logins["expired"] = pluginLogin{expires: time.Now().Add(-time.Minute)}
	logout(first, false)
	if session.Alive() || len(s.pluginUsers) != 0 {
		t.Fatal("最后一个登录退出后宿主未释放")
	}
	if _, err := s.pluginSession(r, st); err == nil || len(s.pluginUsers) != 0 {
		t.Fatal("已注销的排队请求重新创建了宿主")
	}
	third := login()
	next := open(third)
	open(login())
	logout(third, true)
	if next.Alive() || len(s.pluginUsers) != 0 {
		t.Fatal("全量注销未释放宿主")
	}
	fresh := login()
	latest := open(fresh)
	s.logoutPluginUser(r, true)
	if !latest.Alive() {
		t.Fatal("延迟执行的全量注销误关新版本登录")
	}
	key := &principal{UserID: userID(r), APIKeyID: "independent"}
	keyRequest := r.WithContext(context.WithValue(r.Context(), authContextKey{}, key))
	if got, err := s.pluginSession(keyRequest, st); err != nil || got != latest {
		t.Fatal("独立密钥没有复用账号宿主", err)
	}
	logout(fresh, true)
	if !latest.Alive() || len(s.pluginUsers[userID(r)].logins) != 0 {
		t.Fatal("全量注销未移除登录或误关独立密钥使用的宿主")
	}
}
