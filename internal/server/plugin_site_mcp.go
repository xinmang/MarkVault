package server

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"markvault/internal/auth"
	"markvault/internal/plugin"
)

// 全站 MCP 连接的工具名前缀，与按用户连接的 "mcp:" 区分，避免同 ID 冲突。
const siteMCPPrefix = "mcp-site:"

var mcpHeaderPattern = regexp.MustCompile(`(?i)^x-[a-z0-9-]{1,60}$`)

// siteMCPSwitch 读取全站开关；记录缺失或读取失败都视为关闭。
func (s *Server) siteMCPSwitch(r *http.Request) bool {
	var v int
	if s.db.QueryRowContext(r.Context(), "SELECT mcp_site_connections_enabled FROM site_settings WHERE id=1").Scan(&v) != nil {
		return false
	}
	return v == 1
}

// siteMCPConnections 读取全站连接。onlyEnabled 为 true 时，开关关闭则返回空列表。
func (s *Server) siteMCPConnections(r *http.Request, onlyEnabled bool) ([]mcpConnection, error) {
	list := []mcpConnection{}
	if onlyEnabled && !s.siteMCPSwitch(r) {
		return list, nil
	}
	rows, err := s.db.QueryContext(r.Context(), "SELECT id,name,url,transport,auth_header,ciphertext,tools,selected,generation,auto_approved FROM plugin_site_mcp_connections ORDER BY name,id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var c mcpConnection
		var cipher, raw, selected, approved string
		if err = rows.Scan(&c.ID, &c.Name, &c.URL, &c.Transport, &c.Header, &cipher, &raw, &selected, &c.Generation, &approved); err != nil {
			return nil, err
		}
		c.Site = true
		c.HasSecret = cipher != ""
		c.Tools, c.Selected, c.AutoApproved = []object{}, []string{}, []string{}
		if json.Unmarshal([]byte(raw), &c.Tools) != nil || json.Unmarshal([]byte(selected), &c.Selected) != nil || json.Unmarshal([]byte(approved), &c.AutoApproved) != nil {
			return nil, problem(500, "全站 MCP 配置无效")
		}
		list = append(list, c)
	}
	return list, rows.Err()
}

// siteMCPConnectionHandler：GET 对所有登录用户开放（仅在开关开启时返回连接）；写操作只限管理员。
func (s *Server) siteMCPConnectionHandler(w http.ResponseWriter, r *http.Request) error {
	if err := jwtOnly(r); err != nil {
		return err
	}
	if r.Method == "GET" {
		admin, err := s.canManageSite(r)
		if err != nil {
			return err
		}
		list, err := s.siteMCPConnections(r, !admin)
		if err != nil {
			return err
		}
		enabled := s.siteMCPSwitch(r)
		if enabled && len(list) > 0 && s.requirePlugin(r, "markvault.mcp-client") == nil {
			for _, c := range list {
				s.watchMCP(r, c)
			}
		}
		if !admin {
			// 普通用户看不到地址、请求头和凭据状态。
			for i := range list {
				list[i].URL, list[i].Header, list[i].HasSecret = "", "", false
			}
		}
		return success(w, object{"connections": list, "enabled": enabled, "admin": admin})
	}
	if err := s.requireSiteAdmin(r); err != nil {
		return err
	}
	identifier := chi.URLParam(r, "connectionId")
	if r.Method == "DELETE" {
		result, err := s.db.ExecContext(r.Context(), "DELETE FROM plugin_site_mcp_connections WHERE id=?", identifier)
		if err != nil {
			return err
		}
		if n, _ := result.RowsAffected(); n > 0 {
			s.stopMCPConnection("", identifier, true)
		}
		return success(w, object{"deleted": true})
	}
	var input mcpConnection
	if err := decode(w, r, &input); err != nil {
		return err
	}
	u, err := url.Parse(input.URL)
	if err != nil || pluginTarget(u) != nil || u.RawQuery != "" {
		return problem(400, "MCP 地址必须为不含凭据或查询的 HTTPS URL")
	}
	if input.Transport != "http" && input.Transport != "sse" {
		return problem(400, "MCP 传输只支持 http 或 sse")
	}
	if strings.TrimSpace(input.Name) == "" || len(input.Name) > 120 || len(input.Secret) > 8192 || strings.ContainsAny(input.Secret, "\r\n") {
		return problem(400, "MCP 名称或凭据无效")
	}
	if input.Header != "" && !strings.EqualFold(input.Header, "Authorization") && !mcpHeaderPattern.MatchString(input.Header) {
		return problem(400, "认证请求头仅支持 Authorization 或 X-* API Key")
	}
	if identifier == "" {
		identifier = auth.ID()
	}
	var cipher string
	if input.Secret != "" {
		if cipher, err = auth.Encrypt(input.Secret, s.config.EncryptionKey); err != nil {
			return err
		}
	} else {
		var oldURL, oldHeader string
		_ = s.db.QueryRowContext(r.Context(), "SELECT ciphertext,url,auth_header FROM plugin_site_mcp_connections WHERE id=?", identifier).Scan(&cipher, &oldURL, &oldHeader)
		// 地址或请求头变化时丢弃旧凭据，防止把密钥发往新目标。
		if oldURL != input.URL || oldHeader != input.Header {
			cipher = ""
		}
	}
	if input.Selected == nil {
		input.Selected = []string{}
	}
	if input.AutoApproved == nil {
		input.AutoApproved = []string{}
	}
	if len(input.AutoApproved) > 0 {
		var rawTools string
		if e := s.db.QueryRowContext(r.Context(), "SELECT tools FROM plugin_site_mcp_connections WHERE id=? AND url=? AND transport=? AND auth_header=?", identifier, input.URL, input.Transport, input.Header).Scan(&rawTools); e != nil {
			return problem(400, "请先连接并发现工具")
		}
		var tools []object
		_ = json.Unmarshal([]byte(rawTools), &tools)
		for _, name := range input.AutoApproved {
			if !plugin.Has(input.Selected, name) {
				return problem(400, "免确认工具必须已选中")
			}
			found := false
			for _, tool := range tools {
				if str(tool["name"]) == name {
					found = true
				}
			}
			if !found {
				return problem(400, "免确认工具未发现")
			}
		}
	}
	_, err = s.db.ExecContext(r.Context(), `INSERT INTO plugin_site_mcp_connections(id,name,url,transport,auth_header,ciphertext,selected,auto_approved,updated_at) VALUES(?,?,?,?,?,?,?,?,datetime('now')) ON CONFLICT(id) DO UPDATE SET name=excluded.name,url=excluded.url,transport=excluded.transport,auth_header=excluded.auth_header,ciphertext=excluded.ciphertext,selected=excluded.selected,auto_approved=excluded.auto_approved,tools=CASE WHEN plugin_site_mcp_connections.url<>excluded.url OR plugin_site_mcp_connections.transport<>excluded.transport THEN '[]' ELSE plugin_site_mcp_connections.tools END,generation=plugin_site_mcp_connections.generation+1,updated_at=excluded.updated_at`, identifier, input.Name, input.URL, input.Transport, input.Header, cipher, mustJSON(input.Selected), mustJSON(input.AutoApproved))
	if err != nil {
		return err
	}
	s.restartSiteMCP(identifier)
	return success(w, object{"id": identifier})
}

// refreshSiteMCP 由管理员发现全站连接的远端工具；开关关闭时也允许，便于先配置再开放。
func (s *Server) refreshSiteMCP(w http.ResponseWriter, r *http.Request) error {
	if err := jwtOnly(r); err != nil {
		return err
	}
	if err := s.requireSiteAdmin(r); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	r = r.WithContext(ctx)
	list, err := s.siteMCPConnections(r, false)
	if err != nil {
		return err
	}
	for _, c := range list {
		if c.ID != chi.URLParam(r, "connectionId") {
			continue
		}
		session, e := s.openMCP(r, c)
		if e != nil {
			return problem(502, "MCP 连接失败，请检查地址和凭据")
		}
		defer session.Close()
		tools, e := session.Tools()
		if e != nil {
			return problem(502, "MCP 工具发现失败")
		}
		if err := validateMCPTools(tools); err != nil {
			return err
		}
		if err := s.updateMCPTools(ctx, r, c, tools); err != nil {
			return err
		}
		s.restartSiteMCP(c.ID)
		if s.siteMCPSwitch(r) && s.requirePlugin(r, "markvault.mcp-client") == nil {
			s.watchMCP(r, c)
		}
		return success(w, object{"tools": tools})
	}
	return problem(404, "连接不存在")
}
