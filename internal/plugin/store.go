package plugin

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
)

// 与 offline、bundled-catalog、直接下载的 HTTPS 地址区分，保留每个版本安装时的来源及资产地址。
const OfficialCatalogSource = "official-catalog:"

type State struct {
	RuntimeStatus   string         `json:"runtimeStatus,omitempty"`
	LastError       string         `json:"lastError,omitempty"`
	Manifest        Manifest       `json:"manifest"`
	Origin          string         `json:"origin"`
	Enabled         bool           `json:"enabled"`
	Disabled        bool           `json:"disabled"`
	Status          string         `json:"status"`
	Reason          string         `json:"reason,omitempty"`
	Config          map[string]any `json:"config"`
	Grants          []string       `json:"grants"`
	Revision        string         `json:"revision"`
	Digest          string         `json:"digest,omitempty"`
	Previous        string         `json:"previousVersion,omitempty"`
	PreferenceBound bool           `json:"preferenceBound,omitempty"`
}
type Store struct {
	DB               *sql.DB
	Builtins         map[string]Manifest
	RuntimeAvailable bool
	OfficialDigests  map[string]bool
	Policy           Policy
	ValidateConfig   func(map[string]any, map[string]any) error
}

// Policy 由装配方（plugins 包）提供，宿主不内置任何具体插件的名单。
type Policy struct {
	// Preferences 把插件启停绑定到 user_preferences 的布尔列，保持旧设置入口的语义。
	Preferences map[string]string
	// Exclusive 记录插件所属的互斥组；启用一个成员会停用同组的其他成员。
	Exclusive map[string]string
	// Fallback 是互斥组里的兜底成员：启用其他成员时保持原状。
	Fallback map[string]bool
	// DefaultDisabled 的插件由用户按需启用，升级时不自动打开。
	DefaultDisabled map[string]bool
}

// ExclusivePreferences 返回与 column 同属一个互斥组的其他偏好列。
func (p Policy) ExclusivePreferences(column string) []string {
	group := ""
	for id, bound := range p.Preferences {
		if bound == column {
			group = p.Exclusive[id]
		}
	}
	if group == "" {
		return nil
	}
	others := []string{}
	for id, bound := range p.Preferences {
		if bound != column && p.Exclusive[id] == group {
			others = append(others, bound)
		}
	}
	sort.Strings(others)
	return others
}

type stateReader interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func (s *Store) List(ctx context.Context, user string) ([]State, error) {
	return s.list(ctx, s.DB, user)
}

func (s *Store) list(ctx context.Context, db stateReader, user string) ([]State, error) {
	states := map[string]*State{}
	for id, m := range s.Builtins {
		states[id] = &State{Manifest: m, Origin: "builtin", Enabled: !s.Policy.DefaultDisabled[id], Status: "running", Config: map[string]any{}, Grants: []string{}, Revision: m.Version + ":0:0"}
	}
	rows, err := db.QueryContext(ctx, `SELECT i.plugin_id,i.version,COALESCE(i.previous_version,''),i.disabled,i.generation,v.manifest,v.digest,COALESCE(v.source,'') FROM plugin_installations i LEFT JOIN plugin_versions v ON v.plugin_id=i.plugin_id AND v.version=i.version`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var id, ver, previous, source string
		var disabled bool
		var gen int
		var raw, digest sql.NullString
		if err = rows.Scan(&id, &ver, &previous, &disabled, &gen, &raw, &digest, &source); err != nil {
			rows.Close()
			return nil, err
		}
		st := states[id]
		if st == nil {
			m, e := ParseManifest([]byte(raw.String))
			if e != nil {
				continue
			}
			st = &State{Manifest: m, Origin: "community", Config: map[string]any{}, Grants: []string{}}
			states[id] = st
		}
		st.Disabled = disabled
		st.Previous = previous
		st.Digest = digest.String
		if st.Origin != "builtin" && (s.OfficialDigests[st.Digest] || strings.HasPrefix(source, OfficialCatalogSource)) {
			st.Origin = "official"
		}
		st.Revision = fmt.Sprintf("%s:%d:0", ver, gen)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	rows, err = db.QueryContext(ctx, "SELECT plugin_id,enabled,config,grants,generation,last_error FROM plugin_users WHERE user_id=?", user)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var id, config, grants, lastError string
		var enabled bool
		var generation int
		if err = rows.Scan(&id, &enabled, &config, &grants, &generation, &lastError); err != nil {
			rows.Close()
			return nil, err
		}
		if st := states[id]; st != nil {
			st.Enabled = enabled
			st.LastError = lastError
			if json.Unmarshal([]byte(config), &st.Config) != nil || st.Config == nil {
				st.Config = map[string]any{}
				st.Enabled = false
			}
			if json.Unmarshal([]byte(grants), &st.Grants) != nil {
				st.Grants = []string{}
				st.Enabled = false
			}
			st.Revision = strings.TrimSuffix(st.Revision, ":0") + fmt.Sprintf(":%d", generation)
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	// 一次读取全部绑定偏好；列名只来自启动时注册的内置策略。
	if len(s.Policy.Preferences) > 0 {
		ids := make([]string, 0, len(s.Policy.Preferences))
		for id := range s.Policy.Preferences {
			ids = append(ids, id)
		}
		sort.Strings(ids)
		columns := make([]string, len(ids))
		values := make([]bool, len(ids))
		dest := make([]any, len(ids))
		for i, id := range ids {
			columns[i] = s.Policy.Preferences[id]
			dest[i] = &values[i]
		}
		if err := db.QueryRowContext(ctx, "SELECT "+strings.Join(columns, ",")+" FROM user_preferences WHERE user_id=?", user).Scan(dest...); err != nil {
			return nil, err
		}
		for i, id := range ids {
			if st := states[id]; st != nil {
				st.Enabled = values[i]
				st.PreferenceBound = true
				st.Revision += fmt.Sprintf(":%t", st.Enabled)
			}
		}
	}
	resolved := map[string]bool{}
	visiting := map[string]bool{}
	var resolve func(string) bool
	resolve = func(id string) bool {
		st := states[id]
		if st == nil {
			return false
		}
		if resolved[id] {
			return st.Status == "running"
		}
		if visiting[id] {
			return false
		}
		visiting[id] = true
		defer func() { delete(visiting, id); resolved[id] = true }()
		if st.Origin != "builtin" {
			st.Grants = declaredGrants(st.Grants, st.Manifest.Permissions)
		}
		st.Status = "disabled"
		st.Reason = ""
		if st.Disabled || !st.Enabled {
			return false
		}
		for _, p := range st.Manifest.Permissions {
			if st.Origin != "builtin" && !Has(st.Grants, p) {
				st.Status = "pending-authorization"
				st.Reason = "需要重新授权"
				return false
			}
		}
		if len(st.Manifest.Dependencies) > 0 {
			deps := make([]string, 0, len(st.Manifest.Dependencies))
			for dep := range st.Manifest.Dependencies {
				deps = append(deps, dep)
			}
			sort.Strings(deps)
			// 依赖的配置或版本变化也应使使用者的旧调用与待确认操作失效。
			digest := sha256.New()
			for _, dep := range deps {
				d := states[dep]
				if d == nil || d.Manifest.Version != st.Manifest.Dependencies[dep] || !resolve(dep) {
					st.Status = "waiting"
					st.Reason = "依赖不可用: " + dep
					return false
				}
				fmt.Fprintf(digest, "%s=%s;", dep, d.Revision)
			}
			st.Revision += fmt.Sprintf(":%x", digest.Sum(nil)[:16])
		}
		if st.Manifest.Server != "" && !s.RuntimeAvailable {
			st.Status = "unavailable"
			st.Reason = "Deno 2.9.8 运行时不可用"
			return false
		}
		st.Status = "running"
		return true
	}
	result := []State{}
	keys := []string{}
	for id := range states {
		keys = append(keys, id)
	}
	sort.Strings(keys)
	for _, id := range keys {
		resolve(id)
		result = append(result, *states[id])
	}
	return result, nil
}
func (s *Store) Get(ctx context.Context, user, id string) (State, error) {
	return s.get(ctx, s.DB, user, id)
}
func (s *Store) get(ctx context.Context, db stateReader, user, id string) (State, error) {
	list, err := s.list(ctx, db, user)
	if err != nil {
		return State{}, err
	}
	for _, v := range list {
		if v.Manifest.ID == id {
			return v, nil
		}
	}
	return State{}, sql.ErrNoRows
}

var ErrStateChanged = errors.New("插件状态已变化，请刷新后重试")

// 保存和校验使用同一个事务，避免版本切换或其他页面的保存被旧草稿覆盖。
func (s *Store) Save(ctx context.Context, user, id string, enabled bool, config map[string]any, grants []string, expected string) ([]string, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	states, err := s.list(ctx, tx, user)
	if err != nil {
		return nil, err
	}
	var st State
	for _, state := range states {
		if state.Manifest.ID == id {
			st = state
			break
		}
	}
	if st.Manifest.ID == "" || st.Revision != expected {
		return nil, ErrStateChanged
	}
	// 仅切换到停用时保留现有数据，不要求重新提交或校验旧配置。
	if !enabled && config == nil && grants == nil {
		config, grants = st.Config, st.Grants
	}
	for _, p := range grants {
		if !Has(st.Manifest.Permissions, p) {
			return nil, errors.New("不能授予未声明权限")
		}
	}
	if enabled && st.Origin != "builtin" {
		for _, p := range st.Manifest.Permissions {
			if !Has(grants, p) {
				return nil, errors.New("必须明确授予插件所需权限")
			}
		}
	}
	cfg, _ := json.Marshal(config)
	grant, _ := json.Marshal(grants)
	if column := s.Policy.Preferences[id]; column != "" {
		if _, err = tx.ExecContext(ctx, "UPDATE user_preferences SET "+column+"=?,updated_at=datetime('now') WHERE user_id=?", enabled, user); err != nil {
			return nil, err
		}
	}
	// 复用事务中的清单快照，只处理原来开启的互斥成员。
	changed := []string{id}
	if enabled {
		for _, other := range states {
			if !other.Enabled || !s.conflicts(st, other) {
				continue
			}
			otherID := other.Manifest.ID
			if column := s.Policy.Preferences[otherID]; column != "" {
				_, err = tx.ExecContext(ctx, "UPDATE user_preferences SET "+column+"=0,updated_at=datetime('now') WHERE user_id=?", user)
			} else {
				_, err = tx.ExecContext(ctx, `INSERT INTO plugin_users(user_id,plugin_id,enabled) VALUES(?,?,0) ON CONFLICT(user_id,plugin_id) DO UPDATE SET enabled=0,generation=plugin_users.generation+1`, user, otherID)
			}
			if err != nil {
				return nil, err
			}
			changed = append(changed, otherID)
		}
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO plugin_users(user_id,plugin_id,enabled,config,grants) VALUES(?,?,?,?,?) ON CONFLICT(user_id,plugin_id) DO UPDATE SET enabled=excluded.enabled,config=excluded.config,grants=excluded.grants,last_error='',generation=plugin_users.generation+1`, user, id, enabled, string(cfg), string(grant))
	if err != nil {
		return nil, err
	}
	for _, changedID := range changed {
		if err = InvalidateActions(ctx, tx, user, changedID); err != nil {
			return nil, err
		}
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO plugin_audit(user_id,plugin_id,operation) VALUES(?,?,'configure')", user, id); err != nil {
		return nil, err
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	return changed, nil
}

func (s *Store) conflicts(current, other State) bool {
	id, peer := current.Manifest.ID, other.Manifest.ID
	if id == peer || (current.Origin == "builtin") != (other.Origin == "builtin") {
		return false
	}
	if current.Origin == "builtin" {
		group := s.Policy.Exclusive[id]
		return group != "" && group == s.Policy.Exclusive[peer] && !s.Policy.Fallback[peer]
	}
	for _, c := range current.Manifest.Contributes {
		if c.Kind != "theme" && c.Kind != "background" {
			continue
		}
		for _, otherContribution := range other.Manifest.Contributes {
			if otherContribution.Kind == c.Kind {
				return true
			}
		}
	}
	return false
}

// CheckRevision 在存储写事务内再次确认代次，避免已撤权的后台写入跨过版本切换。
func (s *Store) CheckRevision(ctx context.Context, tx *sql.Tx, user, id, revision string) error {
	st, err := s.get(ctx, tx, user, id)
	if err != nil {
		return err
	}
	if st.Status != "running" || st.Revision != revision {
		return ErrStateChanged
	}
	return nil
}

type installBase struct {
	version    string
	generation int64
}

func installation(ctx context.Context, db stateReader, p *Package) (installBase, error) {
	var base installBase
	err := db.QueryRowContext(ctx, "SELECT version,generation FROM plugin_installations WHERE plugin_id=?", p.Manifest.ID).Scan(&base.version, &base.generation)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return base, err
	}
	if base.version == p.Manifest.Version {
		return base, errors.New("版本已安装；发布更新必须使用新版本")
	}
	var existing string
	err = db.QueryRowContext(ctx, "SELECT digest FROM plugin_versions WHERE plugin_id=? AND version=?", p.Manifest.ID, p.Manifest.Version).Scan(&existing)
	if err == nil && existing != p.Digest {
		return base, errors.New("禁止覆盖同版本的不同内容")
	}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return base, err
	}
	return base, nil
}

func (s *Store) Install(ctx context.Context, user string, p *Package, source string) error {
	return s.InstallWithRuntime(ctx, user, p, source, nil)
}

// 预检不得占用 SQLite 唯一连接。提交前重新检查来源版本与代次，不能挪用并发升级的结果。
func (s *Store) InstallWithRuntime(ctx context.Context, user string, p *Package, source string, runtime *Runtime) error {
	// 先核对所有沙盒入口，再执行新包回调和版本切换，避免损坏的资源替换可用版本。
	if err := p.ValidatePageAssets(); err != nil {
		return err
	}
	m := p.Manifest
	var expected installBase
	if len(m.Lifecycle) != 0 {
		base, err := installation(ctx, s.DB, p)
		if err != nil {
			return err
		}
		expected = base
		hook := "install"
		var previous any
		if base.version != "" {
			hook, previous = "upgrade", base.version
		}
		if Has(m.Lifecycle, hook) {
			if runtime == nil || !s.RuntimeAvailable {
				return errors.New("生命周期回调需要 Deno " + DenoVersion)
			}
			args := map[string]any{"id": m.ID, "version": m.Version, "previousVersion": previous}
			if _, err = runtime.CallWithTimeout(ctx, user, m.ID, string(p.Files[m.Server]), "__"+hook, args, nil, startupTimeout); err != nil {
				return fmt.Errorf("插件 %s 预检失败: %w", hook, err)
			}
		}
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	base, err := installation(ctx, tx, p)
	if err != nil {
		return err
	}
	if len(m.Lifecycle) != 0 && base != expected {
		return ErrStateChanged
	}
	old := base.version
	raw, _ := json.Marshal(p.Manifest)
	if _, err = tx.ExecContext(ctx, "INSERT OR IGNORE INTO plugin_versions(plugin_id,version,manifest,digest,archive,source) VALUES(?,?,?,?,?,?)", p.Manifest.ID, p.Manifest.Version, string(raw), p.Digest, p.Archive, source); err != nil {
		return err
	}
	if err = s.switchVersion(ctx, tx, old, p.Manifest, false); err != nil {
		return err
	}
	if err = InvalidateActions(ctx, tx, "", p.Manifest.ID); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO plugin_audit(user_id,plugin_id,operation) VALUES(?,?,'install')", user, p.Manifest.ID); err != nil {
		return err
	}
	return tx.Commit()
}
func (s *Store) Archive(ctx context.Context, id, version string) (*Package, error) {
	var raw []byte
	err := s.DB.QueryRowContext(ctx, "SELECT archive FROM plugin_versions WHERE plugin_id=? AND version=?", id, version).Scan(&raw)
	if err != nil {
		return nil, err
	}
	return ReadPackage(raw)
}
func (s *Store) Admin(ctx context.Context, user, id, action string) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	st, err := s.get(ctx, tx, user, id)
	if err != nil {
		return err
	}
	if st.Origin == "builtin" && (action == "uninstall" || action == "rollback") {
		return errors.New("内置插件不能删除或回滚")
	}
	switch action {
	case "disable", "allow":
		_, err = tx.ExecContext(ctx, `INSERT INTO plugin_installations(plugin_id,version,disabled) VALUES(?,?,?) ON CONFLICT(plugin_id) DO UPDATE SET disabled=excluded.disabled,generation=plugin_installations.generation+1`, id, st.Manifest.Version, action == "disable")
	case "uninstall":
		_, err = tx.ExecContext(ctx, "DELETE FROM plugin_installations WHERE plugin_id=?", id)
		if err == nil {
			_, err = tx.ExecContext(ctx, "DELETE FROM plugin_versions WHERE plugin_id=?", id)
		}
		if err == nil {
			_, err = tx.ExecContext(ctx, "UPDATE plugin_users SET enabled=0,exposed_tools='[]',generation=generation+1 WHERE plugin_id=?", id)
		}
	case "rollback":
		if st.Previous == "" {
			return errors.New("没有可回滚版本")
		}
		var raw string
		if err = tx.QueryRowContext(ctx, "SELECT manifest FROM plugin_versions WHERE plugin_id=? AND version=?", id, st.Previous).Scan(&raw); err != nil {
			return err
		}
		target, e := ParseManifest([]byte(raw))
		if e != nil || target.ID != id || target.Version != st.Previous {
			return errors.New("回滚版本的清单无效")
		}
		err = s.switchVersion(ctx, tx, st.Manifest.Version, target, true)
	default:
		return errors.New("未知维护操作")
	}
	if err != nil {
		return err
	}
	if err = InvalidateActions(ctx, tx, "", id); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO plugin_audit(user_id,plugin_id,operation) VALUES(?,?,?)", user, id, action); err != nil {
		return err
	}
	return tx.Commit()
}
