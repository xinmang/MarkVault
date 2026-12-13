package plugin

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
)

func declaredGrants(grants, permissions []string) []string {
	result := make([]string, 0, len(grants))
	for _, permission := range grants {
		if Has(permissions, permission) {
			result = append(result, permission)
		}
	}
	return result
}

// InvalidateActions 只使该工具或发起助手的确认失效；间接依赖在执行时通过代次校验。
func InvalidateActions(ctx context.Context, tx *sql.Tx, user, id string) error {
	if _, err := tx.ExecContext(ctx, `DELETE FROM plugin_tool_confirmations WHERE plugin_id=? AND (?='' OR user_id=?)`, id, user, user); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `DELETE FROM agent_pending_actions WHERE (plugin_id=? OR agent_id=?) AND (?='' OR user_id=?)`, id, id, user, user)
	return err
}

func (s *Store) checkDependencies(ctx context.Context, tx *sql.Tx, target Manifest) error {
	graph := map[string]Manifest{}
	for id, m := range s.Builtins {
		graph[id] = m
	}
	installed, e := tx.QueryContext(ctx, "SELECT v.manifest FROM plugin_installations i JOIN plugin_versions v ON v.plugin_id=i.plugin_id AND v.version=i.version")
	if e != nil {
		return e
	}
	for installed.Next() {
		var raw string
		if e = installed.Scan(&raw); e != nil {
			installed.Close()
			return e
		}
		var m Manifest
		if json.Unmarshal([]byte(raw), &m) == nil {
			graph[m.ID] = m
		}
	}
	e = installed.Err()
	installed.Close()
	if e != nil {
		return e
	}
	graph[target.ID] = target
	// 缺失依赖允许安装后等待，但已安装依赖的环必须在切换版本前拒绝。
	visiting := map[string]bool{}
	visited := map[string]bool{}
	var cycle func(string) bool
	cycle = func(id string) bool {
		if visiting[id] {
			return true
		}
		if visited[id] {
			return false
		}
		visiting[id] = true
		for dep := range graph[id].Dependencies {
			if _, ok := graph[dep]; ok && cycle(dep) {
				return true
			}
		}
		delete(visiting, id)
		visited[id] = true
		return false
	}
	for id := range graph {
		if cycle(id) {
			return errors.New("插件依赖存在循环")
		}
	}
	return nil
}

// 升级和回滚都先保存离开版本的配置，再切换版本。快照不参与授权或启停恢复。
func (s *Store) switchVersion(ctx context.Context, tx *sql.Tx, old string, target Manifest, rollback bool) error {
	if err := s.checkDependencies(ctx, tx, target); err != nil {
		return err
	}
	id := target.ID
	if old != "" {
		if _, err := tx.ExecContext(ctx, `INSERT OR REPLACE INTO plugin_config_snapshots SELECT plugin_id,?,user_id,config,grants,enabled FROM plugin_users WHERE plugin_id=?`, old, id); err != nil {
			return err
		}
	}
	if rollback {
		if _, err := tx.ExecContext(ctx, `UPDATE plugin_users SET config=COALESCE((SELECT config FROM plugin_config_snapshots c WHERE c.plugin_id=plugin_users.plugin_id AND c.user_id=plugin_users.user_id AND c.version=?),config) WHERE plugin_id=?`, target.Version, id); err != nil {
			return err
		}
	}
	if err := s.prepareUsers(ctx, tx, target, rollback); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO plugin_installations(plugin_id,version,previous_version) VALUES(?,?,NULLIF(?,'')) ON CONFLICT(plugin_id) DO UPDATE SET previous_version=plugin_installations.version,version=excluded.version,generation=plugin_installations.generation+1`, id, target.Version, old); err != nil {
		return err
	}
	return nil
}

func (s *Store) prepareUsers(ctx context.Context, tx *sql.Tx, target Manifest, rollback bool) error {
	rows, err := tx.QueryContext(ctx, "SELECT user_id,enabled,config,grants FROM plugin_users WHERE plugin_id=?", target.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	type change struct {
		user, grants string
		reset        bool
	}
	var changes []change
	for rows.Next() {
		var user, raw, grants string
		var enabled bool
		if err = rows.Scan(&user, &enabled, &raw, &grants); err != nil {
			return err
		}
		var cfg map[string]any
		var permissions []string
		if json.Unmarshal([]byte(raw), &cfg) != nil || cfg == nil || json.Unmarshal([]byte(grants), &permissions) != nil {
			return errors.New("已有配置无效")
		}
		// 已清空且未启用的账号没有待迁移的配置，必填项在下次启用时校验。
		reset := false
		if target.Settings != nil && (enabled || len(cfg) > 0) {
			if s.ValidateConfig == nil {
				return errors.New("缺少插件配置校验器")
			}
			if s.ValidateConfig(cfg, target.Settings) != nil {
				if !rollback {
					return errors.New("新版本与已有配置不兼容，请先调整配置")
				}
				reset = true
			}
		}
		kept, _ := json.Marshal(declaredGrants(permissions, target.Permissions))
		if reset || grants != string(kept) {
			changes = append(changes, change{user, string(kept), reset})
		}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE plugin_users SET exposed_tools='[]',last_error='',generation=generation+1 WHERE plugin_id=?`, target.ID); err != nil {
		return err
	}
	for _, c := range changes {
		if _, err = tx.ExecContext(ctx, `UPDATE plugin_users SET grants=?,enabled=CASE WHEN ? THEN 0 ELSE enabled END,config=CASE WHEN ? THEN '{}' ELSE config END,last_error=CASE WHEN ? THEN '回滚版本与当前配置不兼容，请重新配置后启用' ELSE '' END WHERE plugin_id=? AND user_id=?`, c.grants, c.reset, c.reset, c.reset, target.ID, c.user); err != nil {
			return err
		}
	}
	return nil
}
