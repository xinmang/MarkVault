package server

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"

	"markvault/internal/plugin"
)

type catalogEntry struct {
	Manifest plugin.Manifest `json:"manifest"`
	URL      string          `json:"url,omitempty"`
	Digest   string          `json:"sha256"`
	Origin   string          `json:"origin"`
}

var catalogAsset = regexp.MustCompile(`^/[^/]+/[^/]+/releases/download/[^/]+/[^/]+\.zip$`)
var catalogDigest = regexp.MustCompile(`^[a-f0-9]{64}$`)

// 直接安装与自定义目录只接受固定资产。保留已有非语义化的固定标签，但拒绝动态别名和路径歧义。
func validReleaseAsset(address string) bool {
	target, err := url.Parse(address)
	if err != nil || pluginTarget(target) != nil || target.Host != "github.com" || strings.ContainsAny(address, "?#") || target.RawPath != "" || !catalogAsset.MatchString(target.Path) {
		return false
	}
	path := strings.TrimPrefix(target.Path, "/")
	return plugin.SafePath(path) && !strings.EqualFold(strings.Split(path, "/")[4], "latest")
}

func parseCommunityCatalog(raw []byte) ([]catalogEntry, error) {
	var rows []struct {
		Manifest json.RawMessage `json:"manifest"`
		URL      string          `json:"url"`
		Digest   string          `json:"sha256"`
		Origin   string          `json:"origin"`
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&rows) != nil || decoder.Decode(new(any)) != io.EOF || rows == nil || len(rows) > 100 {
		return nil, problem(400, "目录格式无效")
	}
	entries := make([]catalogEntry, 0, len(rows))
	versions, urls, digests := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for _, row := range rows {
		manifest, err := plugin.ParseManifest(row.Manifest)
		if err != nil || strings.HasPrefix(manifest.ID, "markvault.") {
			return nil, problem(400, "目录清单无效")
		}
		if !validReleaseAsset(row.URL) || !catalogDigest.MatchString(row.Digest) {
			return nil, problem(400, "目录必须固定到带摘要的 Release ZIP 资产")
		}
		key := manifest.ID + "@" + manifest.Version
		if versions[key] || urls[row.URL] || digests[row.Digest] {
			return nil, problem(400, "目录版本、地址或摘要重复")
		}
		versions[key], urls[row.URL], digests[row.Digest] = true, true, true
		entries = append(entries, catalogEntry{Manifest: manifest, URL: row.URL, Digest: row.Digest, Origin: "community"})
	}
	return entries, nil
}

// 该缓存键不是 URL，旧版或手动添加的同地址目录不会自动获得官方身份。
const officialCacheKey = "official"

func (s *Server) parseCatalog(source string, raw []byte) ([]catalogEntry, error) {
	entries, err := parseCommunityCatalog(raw)
	if err != nil || source != officialCacheKey {
		return entries, err
	}
	trusted := s.bundle.OfficialCatalog
	if trusted.URL == "" || trusted.ReleasePrefix == "" {
		return nil, problem(400, "当前构建没有配置官方目录")
	}
	for i := range entries {
		if !strings.HasPrefix(entries[i].URL, trusted.ReleasePrefix) {
			return nil, problem(400, "官方目录只接受项目仓库的 Release 资产")
		}
		entries[i].Origin = "official"
	}
	return entries, nil
}

// 展示与安装使用相同的顺序。相同包优先取离线样例，再取官方目录和自定义来源。
func (s *Server) catalogEntries(ctx context.Context) ([]catalogEntry, error) {
	entries := []catalogEntry{}
	seen := map[string]bool{}
	add := func(e catalogEntry) {
		key := e.Manifest.ID + "@" + e.Manifest.Version + ":" + e.Digest
		if !seen[key] {
			seen[key] = true
			entries = append(entries, e)
		}
	}
	for _, p := range s.bundle.Samples {
		add(catalogEntry{Manifest: p.Manifest, Digest: p.Digest, Origin: "official"})
	}
	slices.SortFunc(entries, func(a, b catalogEntry) int { return strings.Compare(a.Manifest.ID, b.Manifest.ID) })
	rows, err := s.db.QueryContext(ctx, "SELECT source,entries FROM plugin_catalogs ORDER BY source=? DESC,source", officialCacheKey)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var source, raw string
		if err = rows.Scan(&source, &raw); err != nil {
			return nil, err
		}
		extra, parseErr := s.parseCatalog(source, []byte(raw))
		if parseErr != nil {
			continue
		}
		for _, e := range extra {
			add(e)
		}
	}
	return entries, rows.Err()
}

func (s *Server) pluginCatalog(w http.ResponseWriter, r *http.Request) error {
	if err := jwtOnly(r); err != nil {
		return err
	}
	entries, err := s.catalogEntries(r.Context())
	if err != nil {
		return err
	}
	return success(w, object{"entries": entries, "officialAvailable": s.bundle.OfficialCatalog.URL != ""})
}

func (s *Server) pluginCatalogRefresh(w http.ResponseWriter, r *http.Request) error {
	if err := jwtOnly(r); err != nil {
		return err
	}
	if err := s.requireSiteAdmin(r); err != nil {
		return err
	}
	var input struct {
		URL      string `json:"url"`
		Official bool   `json:"official"`
	}
	if err := decode(w, r, &input); err != nil {
		return err
	}
	source := input.URL
	if input.Official {
		if input.URL != "" || s.bundle.OfficialCatalog.URL == "" {
			return problem(400, "官方目录必须使用宿主指定的地址")
		}
		source, input.URL = officialCacheKey, s.bundle.OfficialCatalog.URL
	}
	u, err := url.Parse(input.URL)
	if err != nil || pluginTarget(u) != nil {
		return problem(400, "目录地址必须为 HTTPS")
	}
	client := s.newCatalogClient()
	defer client.CloseIdleConnections()
	req, err := http.NewRequestWithContext(r.Context(), "GET", input.URL, nil)
	if err != nil {
		return err
	}
	resp, err := client.Do(req)
	if err != nil {
		return problem(502, "目录刷新失败")
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return problem(502, "目录刷新失败")
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20+1))
	if err != nil || len(raw) > 1<<20 {
		return problem(400, "目录过大")
	}
	entries, err := s.parseCatalog(source, raw)
	if err != nil {
		return err
	}
	normalized, err := json.Marshal(entries)
	if err != nil || len(normalized) > 1<<20 {
		return problem(400, "目录过大")
	}
	_, err = s.db.ExecContext(r.Context(), `INSERT INTO plugin_catalogs(source,entries,updated_at) VALUES(?,?,?) ON CONFLICT(source) DO UPDATE SET entries=excluded.entries,updated_at=excluded.updated_at`, source, string(normalized), time.Now().UTC().Format(time.RFC3339))
	if err != nil {
		return err
	}
	return success(w, object{"count": len(entries)})
}
func (s *Server) pluginCatalogInstall(w http.ResponseWriter, r *http.Request) error {
	if err := jwtOnly(r); err != nil {
		return err
	}
	if err := s.requireSiteAdmin(r); err != nil {
		return err
	}
	var input struct {
		ID      string `json:"id"`
		Version string `json:"version"`
		Digest  string `json:"sha256"`
	}
	if err := decode(w, r, &input); err != nil {
		return err
	}
	install := func(p *plugin.Package, source string) error {
		if p.Manifest.ID != input.ID || p.Manifest.Version != input.Version || p.Digest != input.Digest {
			return problem(400, "目录身份或摘要不匹配")
		}
		if err := s.plugins.InstallWithRuntime(r.Context(), userID(r), p, source, s.pluginRuntime); err != nil {
			return problem(400, err.Error())
		}
		s.stopPlugins("", p.Manifest.ID)
		return success(w, object{"id": p.Manifest.ID})
	}
	if p := s.bundle.Samples[input.ID]; p != nil && p.Manifest.Version == input.Version && p.Digest == input.Digest {
		return install(p, "bundled-catalog")
	}
	entries, err := s.catalogEntries(r.Context())
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if entry.URL == "" || entry.Manifest.ID != input.ID || entry.Manifest.Version != input.Version || entry.Digest != input.Digest {
			continue
		}
		raw, e := s.pluginDownload(r.Context(), entry.URL)
		if e != nil {
			return problem(502, "目录插件下载失败")
		}
		p, e := plugin.ReadPackage(raw)
		if e != nil {
			return problem(400, "目录插件包无效")
		}
		// 不能仅凭 ID 和版本接受与展示权限、入口或生命周期不一致的清单。
		advertised, _ := json.Marshal(entry.Manifest)
		packaged, _ := json.Marshal(p.Manifest)
		if !bytes.Equal(advertised, packaged) {
			return problem(400, "目录清单与插件包不匹配")
		}
		source := entry.URL
		if entry.Origin == "official" {
			source = plugin.OfficialCatalogSource + source
		}
		return install(p, source)
	}
	return problem(404, "目录中没有该版本")
}
