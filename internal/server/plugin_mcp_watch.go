package server

import (
	"context"
	"encoding/json"
	"maps"
	"net/http"
	"strings"
	"time"

	"markvault/internal/auth"
	"markvault/internal/plugin"
)

// 后台订阅不保留发起请求、明文令牌或请求上下文。按授权来源去重，同一账号的多个会话可独立退出。
type mcpSubscriber struct {
	user, tokenHash, apiKeyID string
	version                   int64
	expires                   time.Time
}

// 请求认证后权限仍可能变化。发现前按当前密钥权限、用户开放范围和连接选择复核。
func (s *Server) mcpKeyAllowed(ctx context.Context, sub mcpSubscriber, c mcpConnection) bool {
	var permissions, exposed string
	err := s.db.QueryRowContext(ctx, `SELECT k.permissions,p.exposed_tools FROM api_keys k
		JOIN plugin_users p ON p.user_id=k.user_id AND p.plugin_id='markvault.mcp-client'
		WHERE k.id=? AND k.user_id=? AND k.status='active'
		AND (k.expires_at IS NULL OR julianday(k.expires_at)>julianday('now'))`, sub.apiKeyID, sub.user).Scan(&permissions, &exposed)
	var grants, names []string
	if err != nil || json.Unmarshal([]byte(permissions), &grants) != nil || json.Unmarshal([]byte(exposed), &names) != nil {
		return false
	}
	for _, tool := range c.Tools {
		local := str(tool["name"])
		if !plugin.Has(c.Selected, local) {
			continue
		}
		name := pluginToolName(mcpPrefix(c)+c.ID, local)
		if plugin.Has(grants, "plugins.tool."+name) && plugin.Has(names, name) {
			return true
		}
	}
	return false
}

func (s *Server) mcpSubscriberActive(ctx context.Context, sub mcpSubscriber, c mcpConnection) bool {
	user := sub.user
	var valid int
	if sub.apiKeyID != "" {
		if !s.mcpKeyAllowed(ctx, sub, c) {
			return false
		}
	} else if sub.tokenHash != "" {
		if !time.Now().Before(sub.expires) || s.db.QueryRowContext(ctx, `SELECT 1 FROM users WHERE id=? AND NOT EXISTS(SELECT 1 FROM revoked_access_tokens WHERE token_hash=?) AND NOT EXISTS(SELECT 1 FROM auth_versions WHERE user_id=? AND version<>?)`, user, sub.tokenHash, user, sub.version).Scan(&valid) != nil {
			return false
		}
	}
	st, err := s.plugins.Get(ctx, user, "markvault.mcp-client")
	return err == nil && st.Status == "running"
}

type mcpWatch struct {
	cancel context.CancelFunc
	done   chan struct{}
	// 由 lifecycleMu 保护。全站连接共用一个会话，最后一个授权来源离开时才关闭。
	sources map[mcpSubscriber]struct{}
}

func (s *Server) watchMCP(r *http.Request, c mcpConnection) {
	p := who(r)
	key := p.UserID + "/" + c.ID
	if c.Site {
		key = "/" + c.ID
	}
	sub := mcpSubscriber{user: p.UserID, apiKeyID: p.APIKeyID}
	// 共享连接可能已有其他有效来源，不能仅依赖后台任选一个来源复核。
	if sub.apiKeyID != "" && !s.mcpKeyAllowed(r.Context(), sub, c) {
		return
	}
	if p.Claims != nil && p.Claims.ExpiresAt != nil {
		sub.tokenHash, sub.version, sub.expires = auth.HashToken(p.Token), p.Claims.Version, p.Claims.ExpiresAt.Time
	}
	s.lifecycleMu.Lock()
	defer s.lifecycleMu.Unlock()
	if s.pluginsClosed {
		return
	}
	if s.mcpWatches == nil {
		s.mcpWatches = map[string]*mcpWatch{}
	}
	var previous <-chan struct{}
	if watch := s.mcpWatches[key]; watch != nil {
		if len(watch.sources) > 0 {
			watch.sources[sub] = struct{}{}
			return
		}
		previous = watch.done
	}
	s.startMCPWatch(key, map[mcpSubscriber]struct{}{sub: {}}, previous)
}

// 调用方持有 lifecycleMu。配置替换时等待旧会话退出，避免同一个连接同时订阅两次。
func (s *Server) startMCPWatch(key string, sources map[mcpSubscriber]struct{}, previous <-chan struct{}) {
	ctx, cancel := context.WithCancel(context.Background())
	watch := &mcpWatch{cancel: cancel, done: make(chan struct{}), sources: sources}
	s.mcpWatches[key] = watch
	go func() {
		defer close(watch.done)
		defer cancel()
		defer func() {
			s.lifecycleMu.Lock()
			if s.mcpWatches[key] == watch {
				delete(s.mcpWatches, key)
			}
			s.lifecycleMu.Unlock()
		}()
		if previous != nil {
			<-previous
		}
		user, id, _ := strings.Cut(key, "/")
		// 全站读取只依赖开关和连接本身，不绑定首个订阅者的身份。
		r := (&http.Request{}).WithContext(context.WithValue(ctx, authContextKey{}, &principal{UserID: user}))
		delay := time.Second
		for ctx.Err() == nil {
			c, err := s.watchedMCPConnection(r, id, user == "")
			if err != nil || !s.hasMCPSubscriber(ctx, watch, c) {
				return
			}
			session, err := s.openMCP(r, c)
			if err == nil {
				if session.Watch() == nil {
					delay = s.followMCP(r, watch, c, session, delay)
				}
				session.Close()
				if !s.hasMCPSubscriber(ctx, watch, c) || (c.Site && !s.siteMCPSwitch(r)) {
					return
				}
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(delay):
			}
			delay = min(delay*2, 30*time.Second)
		}
	}()
}

// 只需一个有效授权。数据库查询期间不持锁，返回后重新核对该来源是否已经退出。
func (s *Server) hasMCPSubscriber(ctx context.Context, watch *mcpWatch, c mcpConnection) bool {
	s.lifecycleMu.Lock()
	defer s.lifecycleMu.Unlock()
	now := time.Now()
	maps.DeleteFunc(watch.sources, func(sub mcpSubscriber, _ struct{}) bool {
		return !sub.expires.IsZero() && !now.Before(sub.expires)
	})
	for len(watch.sources) > 0 && ctx.Err() == nil {
		var sub mcpSubscriber
		for sub = range watch.sources {
			break
		}
		s.lifecycleMu.Unlock()
		active := s.mcpSubscriberActive(ctx, sub, c)
		s.lifecycleMu.Lock()
		if _, ok := watch.sources[sub]; !ok {
			continue
		}
		if active {
			return true
		}
		delete(watch.sources, sub)
	}
	return false
}

func (s *Server) watchedMCPConnection(r *http.Request, id string, site bool) (mcpConnection, error) {
	c := mcpConnection{ID: id, Site: site}
	var raw, selected string
	var err error
	if site {
		err = s.db.QueryRowContext(r.Context(), `SELECT url,transport,auth_header,generation,tools,selected FROM plugin_site_mcp_connections WHERE id=? AND EXISTS(SELECT 1 FROM site_settings WHERE id=1 AND mcp_site_connections_enabled=1)`, id).Scan(&c.URL, &c.Transport, &c.Header, &c.Generation, &raw, &selected)
	} else {
		err = s.db.QueryRowContext(r.Context(), `SELECT url,transport,auth_header,generation,tools,selected FROM plugin_mcp_connections WHERE user_id=? AND id=?`, userID(r), id).Scan(&c.URL, &c.Transport, &c.Header, &c.Generation, &raw, &selected)
	}
	if err == nil {
		err = json.Unmarshal([]byte(raw), &c.Tools)
	}
	if err == nil {
		err = json.Unmarshal([]byte(selected), &c.Selected)
	}
	return c, err
}

// 重连和变更通知都只重新发现工具，绝不重放工具调用。
func (s *Server) followMCP(r *http.Request, watch *mcpWatch, c mcpConnection, session *plugin.MCPSession, delay time.Duration) time.Duration {
	ctx := r.Context()
	timer := time.NewTicker(time.Minute)
	defer timer.Stop()
	for ctx.Err() == nil {
		tools, err := session.Tools()
		if err != nil || validateMCPTools(tools) != nil {
			return delay
		}
		if mustJSON(tools) != mustJSON(c.Tools) {
			// 远端分页发现可能耗时较长，回写前再核对订阅者和连接代次。
			if !s.hasMCPSubscriber(ctx, watch, c) || s.saveMCPTools(ctx, r, c, tools, true) != nil {
				return delay
			}
			c.Tools = tools
			c.Generation++
		}
		delay = time.Second
		select {
		case <-ctx.Done():
			return delay
		case <-session.Lost():
			return delay
		case <-session.Changes():
		case <-timer.C:
		}
		if !s.hasMCPSubscriber(ctx, watch, c) || !s.mcpConnectionCurrent(r, c) {
			return delay
		}
	}
	return delay
}

// 个人连接沿用“账号/连接”键，全站使用空账号的“/连接”。只传账号表示该账号停用插件。
func (s *Server) stopMCPWatches(user, connection string) {
	s.removeMCPSubscribers(func(key string, sub mcpSubscriber) bool {
		if connection != "" {
			return key == user+"/"+connection
		}
		return user == "" || sub.user == user
	})
}

// 注销只撤销对应的登录授权。全量注销也不撤销独立的 API Key 或新版本的登录。
func (s *Server) logoutMCP(r *http.Request, all bool) {
	p := who(r)
	hash := auth.HashToken(p.Token)
	s.removeMCPSubscribers(func(_ string, sub mcpSubscriber) bool {
		return sub.user == p.UserID && sub.apiKeyID == "" && (sub.tokenHash == hash || (all && sub.version <= p.Claims.Version))
	})
}

// 停用、删除或重新分配权限只撤下该密钥，保留其他会话和密钥的订阅。
func (s *Server) removeMCPKey(user, keyID string) {
	s.removeMCPSubscribers(func(_ string, sub mcpSubscriber) bool {
		return keyID != "" && sub.user == user && sub.apiKeyID == keyID
	})
}

func (s *Server) removeMCPSubscribers(remove func(string, mcpSubscriber) bool) {
	s.lifecycleMu.Lock()
	var watches []*mcpWatch
	for key, watch := range s.mcpWatches {
		for source := range watch.sources {
			if remove(key, source) {
				delete(watch.sources, source)
			}
		}
		if len(watch.sources) == 0 {
			watch.cancel()
			watches = append(watches, watch)
		}
	}
	s.lifecycleMu.Unlock()
	for _, watch := range watches {
		<-watch.done
	}
}

func (s *Server) mcpConnectionCurrent(r *http.Request, c mcpConnection) bool {
	var valid int
	if c.Site {
		return s.db.QueryRowContext(r.Context(), `SELECT 1 FROM plugin_site_mcp_connections WHERE id=? AND generation=? AND EXISTS(SELECT 1 FROM site_settings WHERE id=1 AND mcp_site_connections_enabled=1)`, c.ID, c.Generation).Scan(&valid) == nil
	}
	return s.db.QueryRowContext(r.Context(), `SELECT 1 FROM plugin_mcp_connections WHERE user_id=? AND id=? AND generation=?`, userID(r), c.ID, c.Generation).Scan(&valid) == nil
}

// 更新连接只重建已有订阅，不把执行配置修改的管理员自动加入订阅者。
func (s *Server) restartSiteMCP(id string) {
	s.pluginRuntime.StopConnection("", "markvault.mcp-client", siteMCPPrefix+id)
	key := "/" + id
	s.lifecycleMu.Lock()
	old := s.mcpWatches[key]
	if !s.pluginsClosed && old != nil && len(old.sources) > 0 {
		old.cancel()
		s.startMCPWatch(key, maps.Clone(old.sources), old.done)
	}
	s.lifecycleMu.Unlock()
	if old != nil {
		<-old.done
	}
}

// 关闭站点开关只清理全站订阅及调用，不能按插件整体取消个人连接。
func (s *Server) stopSiteMCP() {
	// 执行会话与订阅独立，必须包含只有在途调用而没有订阅的连接。
	rows, err := s.db.Query("SELECT id FROM plugin_site_mcp_connections")
	if err == nil {
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				s.pluginRuntime.StopConnection("", "markvault.mcp-client", siteMCPPrefix+id)
			}
		}
		rows.Close()
	}
	s.removeMCPSubscribers(func(key string, _ mcpSubscriber) bool { return strings.HasPrefix(key, "/") })
}
