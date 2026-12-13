package server

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"markvault/internal/plugin"
)

type catalogTransport struct {
	bodies    map[string][]byte
	redirects map[string]string
	calls     []string
}

func (m *catalogTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	address := r.URL.String()
	m.calls = append(m.calls, address)
	if r.Method != "GET" || r.Header.Get("Authorization") != "" {
		return nil, fmt.Errorf("不应向目录发送登录凭据或非 GET 请求")
	}
	body, ok := m.bodies[address]
	status := 200
	headers := http.Header{}
	if location := m.redirects[address]; location != "" {
		headers.Set("Location", location)
		status = 302
	} else if !ok {
		return nil, fmt.Errorf("拒绝未登记的模拟目标 %s", address)
	}
	return &http.Response{StatusCode: status, Header: headers, Body: io.NopCloser(bytes.NewReader(body)), Request: r}, nil
}

// 用发布工具的实际输出验证消费者，避免测试手写的目录与生成格式脱节。
func generatedCatalog(t *testing.T, p *plugin.Package, address string) []byte {
	t.Helper()
	dir := t.TempDir()
	input, output := filepath.Join(dir, "input.json"), filepath.Join(dir, "catalog.json")
	raw, err := json.Marshal([]object{{"archive": "test.zip", "url": address, "id": p.Manifest.ID, "version": p.Manifest.Version, "sha256": p.Digest}})
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(input, raw, 0600); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(dir, "test.zip"), p.Archive, 0600); err != nil {
		t.Fatal(err)
	}
	cmd := exec.CommandContext(t.Context(), filepath.Join(runtime.GOROOT(), "bin", "go"), "run", "../../cmd/markvault-catalog", "-initial", "-input", input, "-out", output)
	cmd.Env = append(os.Environ(), "GOPROXY=off", "GOSUMDB=off", "GOTOOLCHAIN=local")
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("目录生成失败 %s %v", out, err)
	}
	raw, err = os.ReadFile(output)
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func catalogFixture(t *testing.T) (*fixture, *catalogTransport) {
	t.Helper()
	mock := &catalogTransport{bodies: map[string][]byte{}, redirects: map[string]string{}}
	f := setup(t)
	// 只替换当前实例的传输层，目录和安装仍分别使用线上重定向策略。
	f.handler.(*Server).newCatalogClient = func() *http.Client {
		client := pluginHTTPClient()
		client.Transport = mock
		return client
	}
	return f, mock
}

func TestPluginCatalogOfficial(t *testing.T) {
	f, mock := catalogFixture(t)
	s := f.handler.(*Server)
	admin, _ := f.account("alice")
	user, _ := f.account("bobby")
	const refresh = "/api/v1/plugin-admin/catalog/refresh"
	const install = "/api/v1/plugin-admin/catalog/install"
	source := s.bundle.OfficialCatalog
	if source.URL == "" || source.ReleasePrefix == "" {
		t.Fatal("缺少官方目录配置")
	}
	// 发布前校验仓库中的正式快照。离线示例不依赖这个文件。
	snapshot, err := os.ReadFile("../../plugins/official-catalog.json")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.parseCatalog(officialCacheKey, snapshot); err != nil {
		t.Fatal(err)
	}
	p, err := plugin.ReadPackage(pluginZip(t, "1.0.0", []string{}, nil))
	if err != nil {
		t.Fatal(err)
	}
	asset := source.ReleasePrefix + "v1.0.0/test.zip"
	row := catalogEntry{Manifest: p.Manifest, Digest: p.Digest, URL: asset, Origin: "official"}
	query := object{"official": true}
	check(t, f.request("POST", refresh, user, query), 403)
	check(t, f.request("POST", refresh, admin, object{"official": true, "url": source.URL}), 400)
	if len(mock.calls) != 0 {
		t.Fatal("无效刷新触发了网络请求")
	}
	catalog := func(origin string) {
		t.Helper()
		result := data(t, f.request("GET", "/api/v1/plugins/catalog", user, nil), 200)
		entries := result["entries"].([]any)
		if result["officialAvailable"] != true || len(entries) != len(s.bundle.Samples)+1 {
			t.Fatal("官方目录未启用或重复展示条目", len(entries))
		}
		extra := entries[len(entries)-1].(object)
		if extra["origin"] != origin || extra["sha256"] != p.Digest {
			t.Fatal("来源或摘要不符", extra)
		}
	}
	mock.bodies[source.URL] = []byte(mustJSON([]catalogEntry{row}))
	// 作为自定义来源提交，即使地址相同，也不能继承官方身份。
	check(t, f.request("POST", refresh, admin, object{"url": source.URL}), 200)
	catalog("community")
	check(t, f.request("POST", refresh, admin, query), 200)
	catalog("official")
	row.URL = "https://github.com/example/other/releases/download/v1.0.0/test.zip"
	mock.bodies[source.URL] = []byte(mustJSON([]catalogEntry{row}))
	check(t, f.request("POST", refresh, admin, query), 400)
	catalog("official")
	mock.bodies[asset] = p.Archive
	selection := object{"id": p.Manifest.ID, "version": p.Manifest.Version, "sha256": p.Digest}
	check(t, f.request("POST", install, admin, selection), 200)
	mock.bodies[source.URL] = []byte("[]")
	check(t, f.request("POST", refresh, admin, query), 200)
	catalog("community")
	state := data(t, f.request("GET", "/api/v1/plugins/"+p.Manifest.ID, user, nil), 200)
	if state["origin"] != "official" || state["enabled"] != false {
		t.Fatal("已安装包来源应与安装时一致，且需用户启用", state)
	}
}

func TestPluginCatalogOffline(t *testing.T) {
	f, mock := catalogFixture(t)
	admin, _ := f.account("alice")
	user, _ := f.account("bobby")
	const source = "https://catalog.example.invalid/community.json"
	const refresh = "/api/v1/plugin-admin/catalog/refresh"
	const install = "/api/v1/plugin-admin/catalog/install"
	const direct = "/api/v1/plugin-admin/install"
	const detail = "/api/v1/plugins/example.test"
	const first = "https://github.com/example/test/releases/download/v1.0.0/test.zip"
	const second = "https://github.com/example/test/releases/download/v1.1.0/test.zip"
	const asset = "https://release-assets.githubusercontent.com/test/asset.zip?signature=mock"
	archive := func(version string, permissions []string) *plugin.Package {
		p, err := plugin.ReadPackage(pluginZip(t, version, permissions, nil))
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	v1 := archive("1.0.0", []string{"storage.read"})
	v2 := archive("1.1.0", []string{"storage.read", "network.fetch"})
	entry := catalogEntry{Manifest: v1.Manifest, URL: first, Digest: v1.Digest, Origin: "official"}
	query := object{"url": source}
	selection := object{"id": v1.Manifest.ID, "version": v1.Manifest.Version, "sha256": v1.Digest}
	post := func(path string, body object, status int) {
		t.Helper()
		check(t, f.request("POST", path, admin, body), status)
	}
	get := func() object { return data(t, f.request("GET", detail, user, nil), 200) }
	check(t, f.request("POST", refresh, user, query), 403)
	check(t, f.request("POST", install, user, selection), 403)
	check(t, f.request("POST", direct, user, object{"url": first}), 403)
	post(refresh, object{"url": "http://catalog.example.invalid"}, 400)
	post(direct, object{"url": "https://github.com/example/test/releases/download/latest/test.zip"}, 400)
	post(direct, object{"url": "https://elsewhere.invalid/example/test/releases/download/v1.0.0/test.zip"}, 400)
	for _, invalid := range []string{first + "?download=1", first + "#", first + "/extra.zip", first + ".txt", strings.Replace(first, "v1.0.0", "LATEST", 1)} {
		post(direct, object{"url": invalid}, 400)
	}
	post(direct, object{"url": first, "sha256": "wrong"}, 400)
	if len(mock.calls) != 0 {
		t.Fatal("验证失败仍发起下载", mock.calls)
	}
	publishLocal := func(entries ...catalogEntry) {
		t.Helper()
		raw, err := json.Marshal(entries)
		if err != nil {
			t.Fatal(err)
		}
		mock.bodies[source] = raw
	}
	publishLocal(entry)
	post(refresh, query, 200)
	catalog := data(t, f.request("GET", "/api/v1/plugins/catalog", user, nil), 200)["entries"].([]any)
	item := catalog[len(catalog)-1].(object)
	if item["origin"] != "community" || item["sha256"] != v1.Digest || item["url"] != first {
		t.Fatal("目录来源或摘要错误", item)
	}
	publishLocal(entry, entry)
	post(refresh, query, 400)
	mock.bodies[source] = bytes.Repeat([]byte{' '}, (1<<20)+1)
	post(refresh, query, 400)
	mock.redirects[source] = "https://other.invalid/path"
	post(refresh, query, 502)
	delete(mock.redirects, source)
	mock.bodies[first] = v2.Archive
	post(install, selection, 400)
	// 同身份且包内清单相同，只有 ZIP 字节被修改。
	mock.bodies[first] = append(bytes.Clone(v1.Archive), 0)
	if result := check(t, f.request("POST", install, admin, selection), 400); !strings.Contains(mustJSON(result), "摘要") {
		t.Fatal("没有触发摘要校验", result)
	}
	changed := entry
	changed.Manifest.Permissions = []string{}
	publishLocal(changed)
	post(refresh, query, 200)
	mock.bodies[first] = v1.Archive
	post(install, selection, 400)
	var count int
	if err := f.db.QueryRow("SELECT count(*) FROM plugin_versions WHERE plugin_id='example.test'").Scan(&count); err != nil || count != 0 {
		t.Fatal("失败安装留下版本", count, err)
	}
	mock.bodies[source] = generatedCatalog(t, v1, first)
	post(refresh, query, 200)
	mock.redirects[first] = "https://other.invalid/test.zip"
	before := len(mock.calls)
	post(install, selection, 502)
	if len(mock.calls) != before+1 {
		t.Fatal("错误地跟随了跨目标重定向")
	}
	mock.redirects[first] = asset
	mock.bodies[asset] = v1.Archive
	post(install, selection, 200)
	if st := get(); st["enabled"] != false || st["origin"] != "community" || st["digest"] != v1.Digest {
		t.Fatal("安装状态异常", st)
	}
	saved := data(t, f.request("PUT", detail, user, object{"enabled": true, "grants": v1.Manifest.Permissions, "config": object{"color": "blue"}}), 200)
	mock.bodies[second] = v2.Archive
	post(direct, object{"url": second, "sha256": v1.Digest}, 400)
	if st := get(); st["revision"] != saved["revision"] || st["status"] != "running" {
		t.Fatal("失败升级改变运行版本", st)
	}
	post(direct, object{"url": second, "sha256": strings.ToUpper(v2.Digest)}, 200)
	if st := get(); st["status"] != "pending-authorization" || st["previousVersion"] != "1.0.0" {
		t.Fatal("新增权限未等待授权", st)
	}
	for address, p := range map[string]*plugin.Package{first: v1, second: v2} {
		var origin, digest string
		if err := f.db.QueryRow("SELECT source,digest FROM plugin_versions WHERE plugin_id=? AND version=?", p.Manifest.ID, p.Manifest.Version).Scan(&origin, &digest); err != nil || origin != address || digest != p.Digest {
			t.Fatal("版本来源或摘要不匹配", origin, digest, err)
		}
	}
	before = len(mock.calls)
	post("/api/v1/plugin-admin/example.test/rollback", nil, 200)
	if st := get(); st["status"] != "running" || st["digest"] != v1.Digest || st["config"].(object)["color"] != "blue" || len(mock.calls) != before {
		t.Fatal("离线回滚未恢复上一版本及配置", st)
	}
}

func TestPluginCatalogValidation(t *testing.T) {
	p, err := plugin.ReadPackage(pluginZip(t, "1.0.0", []string{}, nil))
	if err != nil {
		t.Fatal(err)
	}
	e := catalogEntry{Manifest: p.Manifest, URL: "https://github.com/example/test/releases/download/v1.0.0/test.zip", Digest: p.Digest}
	good := mustJSON([]catalogEntry{e})
	if _, err := parseCommunityCatalog([]byte(good)); err != nil {
		t.Fatal(err)
	}
	for _, raw := range []string{"null", good + "[]", strings.Replace(good, "example.test", "markvault.test", 1), strings.Replace(good, "v1.0.0", "latest", 1), strings.Replace(good, "github.com", "other.invalid", 1), strings.Replace(good, "test.zip", "test.zip?key=1", 1), strings.Replace(good, "https:", "http:", 1), strings.Replace(good, e.Digest, "xyz", 1), strings.Replace(good, `"permissions":`, `"unknown":true,"permissions":`, 1)} {
		if _, err := parseCommunityCatalog([]byte(raw)); err == nil {
			t.Fatal("无效目录未拒绝", raw)
		}
	}
}
