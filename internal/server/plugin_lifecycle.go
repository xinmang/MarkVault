package server

import (
	"context"
	"errors"
	"net/http"
	"sync"
	"time"

	"markvault/internal/auth"
	"markvault/internal/plugin"
)

type pluginLogin struct {
	version int64
	expires time.Time
}

// userPlugins 按账号保留依赖注册表；进程按需启动，空闲五分钟后逆序回收。
type userPlugins struct {
	mu             sync.Mutex
	registry       *plugin.Registry
	states         map[string]plugin.State
	sessions       map[string]*plugin.Session
	roots          map[string]bool
	failed         map[string]string
	idle           *time.Timer
	idleGeneration uint64
	// 只保留登录摘要、版本与过期时间。独立的 API Key 不随登录注销。
	logins  map[string]pluginLogin
	keyUsed bool
	stopped bool
}

// 只保留仍被已调用插件使用的依赖。失败时不把本次请求加入根节点。
func (u *userPlugins) prune() {
	if u.registry == nil {
		return
	}
	entries := u.registry.Snapshot()
	keep := map[string]bool{}
	var visit func(string)
	visit = func(id string) {
		if keep[id] {
			return
		}
		keep[id] = true
		for dep := range entries[id].Manifest.Dependencies {
			visit(dep)
		}
	}
	for id := range u.roots {
		if entries[id].Phase != plugin.Running {
			delete(u.roots, id)
			continue
		}
		visit(id)
	}
	for id, entry := range entries {
		if entry.Phase == plugin.Running && !keep[id] {
			_ = u.registry.Stop(context.Background(), id)
		}
	}
}

// 等待账号锁时不能占用全局锁。排队期间旧宿主可能已被回收，拿到锁后必须复核。
func (s *Server) lockPluginUser(user string, create bool) *userPlugins {
	for {
		s.lifecycleMu.Lock()
		if s.pluginsClosed {
			s.lifecycleMu.Unlock()
			return nil
		}
		u := s.pluginUsers[user]
		if u == nil && create {
			if s.pluginUsers == nil {
				s.pluginUsers = make(map[string]*userPlugins)
			}
			u = &userPlugins{}
			s.pluginUsers[user] = u
		}
		s.lifecycleMu.Unlock()
		if u == nil {
			return nil
		}
		u.mu.Lock()
		s.lifecycleMu.Lock()
		current := !s.pluginsClosed && s.pluginUsers[user] == u
		s.lifecycleMu.Unlock()
		if current {
			return u
		}
		if u.stopped {
			u.mu.Unlock()
			return nil
		}
		u.mu.Unlock()
	}
}

func (s *Server) resetPluginIdle(user string, u *userPlugins) {
	u.idleGeneration++
	generation := u.idleGeneration
	if u.idle != nil {
		u.idle.Stop()
	}
	u.idle = time.AfterFunc(5*time.Minute, func() {
		s.expirePluginUser(user, u, generation)
	})
}

func (s *Server) expirePluginUser(user string, u *userPlugins, generation uint64) {
	u.mu.Lock()
	defer u.mu.Unlock()
	// Stop 无法撤回已经开始等待账号锁的回调。
	if u.idleGeneration == generation {
		s.closePluginUser(user, u)
	}
}

// 调用方持有账号锁。等待进程退出期间保留索引，避免同账号同时启动两套宿主。
func (s *Server) closePluginUser(user string, u *userPlugins) {
	u.idleGeneration++
	if u.idle != nil {
		u.idle.Stop()
		u.idle = nil
	}
	if u.registry != nil {
		_ = u.registry.Close(context.Background())
	}
	u.registry, u.sessions, u.states, u.roots, u.failed = nil, nil, nil, nil, nil
	u.logins = nil
	s.lifecycleMu.Lock()
	if s.pluginUsers[user] == u {
		delete(s.pluginUsers, user)
	}
	s.lifecycleMu.Unlock()
}

// 运行态只用于目录展示。执行前仍按当前配置检查可用性，失败后允许下一次请求重试。
func (s *Server) pluginRuntimeStates(user string, list []plugin.State) {
	u := s.lockPluginUser(user, false)
	if u != nil {
		defer u.mu.Unlock()
	}
	for i := range list {
		st := &list[i]
		id := st.Manifest.ID
		if st.Status != "running" || st.Manifest.Server == "" {
			continue
		}
		st.RuntimeStatus = "idle"
		if u == nil || u.states[id].Revision != st.Revision {
			continue
		}
		session := u.sessions[id]
		if session != nil && session.Alive() {
			st.RuntimeStatus = "running"
			continue
		}
		if session != nil || u.failed[id] == st.Revision {
			st.RuntimeStatus = "failed"
			st.Status = "failed"
			st.Reason = "插件或依赖启动或运行失败，可重试"
		}
	}
}

// 即使账号持续活跃，也要淘汰刷新前已过期的登录。
func (u *userPlugins) pruneLogins(now time.Time) {
	for hash, login := range u.logins {
		if !now.Before(login.expires) {
			delete(u.logins, hash)
		}
	}
}

func (s *Server) trackPluginLogin(r *http.Request, u *userPlugins) error {
	p := who(r)
	now := time.Now()
	u.pruneLogins(now)
	if p.APIKeyID != "" {
		u.keyUsed = true
		return nil
	}
	if p.Claims == nil || p.Claims.ExpiresAt == nil {
		return nil
	}
	if !now.Before(p.Claims.ExpiresAt.Time) {
		return problem(401, "登录状态已失效")
	}
	hash := auth.HashToken(p.Token)
	if _, known := u.logins[hash]; known {
		return nil
	}
	// 请求可能在认证后排队，首次绑定时复核注销状态，避免旧请求重建宿主。
	var valid bool
	err := s.db.QueryRowContext(r.Context(), `SELECT NOT EXISTS(SELECT 1 FROM revoked_access_tokens WHERE token_hash=?)
  AND NOT EXISTS(SELECT 1 FROM auth_versions WHERE user_id=? AND version<>?)`, hash, p.UserID, p.Claims.Version).Scan(&valid)
	if err != nil {
		return err
	}
	if !valid {
		return problem(401, "登录状态已失效")
	}
	if u.logins == nil {
		u.logins = make(map[string]pluginLogin)
	}
	u.logins[hash] = pluginLogin{version: p.Claims.Version, expires: p.Claims.ExpiresAt.Time}
	return nil
}

// 仅撤下此次注销涉及的登录，不影响其他登录、独立密钥或全量注销后的新版本。
func (s *Server) logoutPluginUser(r *http.Request, all bool) {
	p := who(r)
	u := s.lockPluginUser(p.UserID, false)
	if u == nil {
		return
	}
	defer u.mu.Unlock()
	u.pruneLogins(time.Now())
	delete(u.logins, auth.HashToken(p.Token))
	if all {
		for hash, login := range u.logins {
			if login.version <= p.Claims.Version {
				delete(u.logins, hash)
			}
		}
	}
	if len(u.logins) == 0 && !u.keyUsed {
		s.closePluginUser(p.UserID, u)
	}
}

func (s *Server) pluginSession(r *http.Request, state plugin.State) (*plugin.Session, error) {
	user := userID(r)
	u := s.lockPluginUser(user, true)
	if u == nil {
		return nil, problem(503, "插件宿主已关闭")
	}
	defer func() {
		// 首次读取或校验失败时没有运行态可展示，直接释放占位。
		if u.registry == nil {
			s.closePluginUser(user, u)
		} else if u.idle == nil {
			s.resetPluginIdle(user, u)
		}
		u.mu.Unlock()
	}()
	list, err := s.plugins.List(r.Context(), user)
	if err != nil {
		return nil, err
	}
	states := map[string]plugin.State{}
	for _, st := range list {
		states[st.Manifest.ID] = st
	}
	current, ok := states[state.Manifest.ID]
	if !ok || current.Status != "running" || current.Revision != state.Revision || current.Manifest.Server == "" {
		return nil, problem(409, "插件状态已变化")
	}
	if err := s.trackPluginLogin(r, u); err != nil {
		return nil, err
	}
	if u.registry == nil {
		u.registry = plugin.NewRegistry()
		u.states = map[string]plugin.State{}
		u.sessions = map[string]*plugin.Session{}
		u.roots = map[string]bool{}
		u.failed = map[string]string{}
	}
	// 更新或移除的节点只级联停止其使用者；无关进程复用已有实例。
	for id, old := range u.states {
		st, exists := states[id]
		session := u.sessions[id]
		if !exists || st.Revision != old.Revision || st.Status != old.Status || (session != nil && !session.Alive()) {
			_ = u.registry.Unregister(context.Background(), id)
			delete(u.states, id)
			delete(u.failed, id)
		}
	}
	u.prune()
	wanted := map[string]bool{}
	for id, entry := range u.registry.Snapshot() {
		if entry.Phase == plugin.Running {
			wanted[id] = true
		}
	}
	var want func(string) error
	want = func(id string) error {
		if wanted[id] {
			return nil
		}
		wanted[id] = true
		st := states[id]
		for dep := range st.Manifest.Dependencies {
			if e := want(dep); e != nil {
				return e
			}
		}
		if _, registered := u.states[id]; registered {
			return nil
		}
		err := u.registry.Register(st.Manifest, s.pluginActivate(user, u, st))
		if err == nil {
			u.states[id] = st
		}
		return err
	}
	if err = want(state.Manifest.ID); err != nil {
		return nil, err
	}
	phases := u.registry.Start(r.Context(), wanted)
	for id := range wanted {
		switch phases[id] {
		case plugin.Running:
			delete(u.failed, id)
		case plugin.Failed, plugin.Waiting:
			u.failed[id] = states[id].Revision
		}
	}
	if phases[state.Manifest.ID] != plugin.Running {
		u.prune()
		return nil, problem(502, "插件或依赖启动失败")
	}
	u.roots[state.Manifest.ID] = true
	s.resetPluginIdle(user, u)
	return u.sessions[state.Manifest.ID], nil
}

func (s *Server) pluginActivate(user string, u *userPlugins, st plugin.State) plugin.Activate {
	return func(ctx context.Context) (plugin.Cleanup, error) {
		if st.Manifest.Server == "" {
			return nil, nil
		}
		archive, e := s.plugins.Archive(ctx, st.Manifest.ID, st.Manifest.Version)
		if e != nil {
			return nil, e
		}
		// 后台任务不继承某次请求的确认或 API Key 权限。
		identity := context.WithValue(context.Background(), authContextKey{}, &principal{UserID: user})
		background := s.pluginBroker((&http.Request{}).WithContext(identity), st, false)
		session, e := s.pluginRuntime.OpenSession(ctx, user, st.Manifest.ID, string(archive.Files[st.Manifest.Server]), func(ctx context.Context, method string, args map[string]any) (any, error) {
			if method != "config" && method != "storage.get" && method != "storage.set" {
				return nil, errors.New("后台任务仅可访问插件配置和存储")
			}
			return background(ctx, method, args)
		})
		if e != nil {
			return nil, e
		}
		u.sessions[st.Manifest.ID] = session
		go u.watch(st, session)
		return func(context.Context) error {
			session.Close()
			delete(u.sessions, st.Manifest.ID)
			return nil
		}, nil
	}
}

// 任务失败时无需等到下次请求。正常停用和替换均由持锁方删除旧会话。
func (u *userPlugins) watch(st plugin.State, session *plugin.Session) {
	<-session.Done()
	u.mu.Lock()
	defer u.mu.Unlock()
	id := st.Manifest.ID
	if u.sessions[id] != session {
		return
	}
	u.failed[id] = st.Revision
	_ = u.registry.Stop(context.Background(), id)
	u.prune()
}

func (s *Server) callPlugin(r *http.Request, st plugin.State, method string, args object, broker plugin.Broker, timeout time.Duration) (any, error) {
	ctx, cancel := context.WithTimeout(r.Context(), timeout)
	defer cancel()
	session, err := s.pluginSession(r.WithContext(ctx), st)
	if err != nil {
		return nil, err
	}
	return session.Call(ctx, method, args, broker)
}

// 空插件名释放整个账号，单个插件变更只清理它及其反向依赖。
func (s *Server) stopPlugins(user, id string) {
	if id == "" || id == "markvault.mcp-client" {
		s.stopMCPWatches(user, "")
	}
	s.lifecycleMu.Lock()
	users := make(map[string]*userPlugins)
	for uid, u := range s.pluginUsers {
		if user == "" || uid == user {
			users[uid] = u
		}
	}
	s.lifecycleMu.Unlock()
	for uid, u := range users {
		u.mu.Lock()
		if id == "" {
			u.stopped = true
			s.closePluginUser(uid, u)
		} else if u.registry != nil {
			if _, exists := u.states[id]; exists {
				_ = u.registry.Unregister(context.Background(), id)
				delete(u.states, id)
				delete(u.failed, id)
				u.prune()
				if len(u.states) == 0 {
					s.closePluginUser(uid, u)
				}
			}
		}
		u.mu.Unlock()
	}
	if user == "" && id == "" {
		s.pluginRuntime.Stop(user, id)
	} else {
		// 注册表已逐实例关闭脚本，不能再按名称取消期间新建的同名会话。
		s.pluginRuntime.StopConnection(user, id, "")
	}
}

func (s *Server) Close() error {
	s.closeOnce.Do(func() {
		// 先停止接收新会话，再对现有宿主和订阅做快照并逐一回收。
		s.lifecycleMu.Lock()
		s.pluginsClosed = true
		s.lifecycleMu.Unlock()
		s.stopPlugins("", "")
	})
	return nil
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) { s.handler.ServeHTTP(w, r) }
