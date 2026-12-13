package server

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"markvault/internal/config"
	"markvault/internal/plugin"
)

func lifecycleFixture(t *testing.T) *fixture {
	t.Helper()
	path := os.Getenv("MARKVAULT_DENO_PATH")
	if path == "" {
		path, _ = filepath.Abs("../../.data/tools/deno/deno.exe")
	}
	if !plugin.NewRuntime(path).Available() {
		t.Skip("需要 Deno 2.9.8")
	}
	return setupConfig(t, func(c *config.Config) { c.DenoPath = path })
}

func lifecyclePackage(t *testing.T, version, code string, hooks ...string) *plugin.Package {
	t.Helper()
	m := plugin.Manifest{ID: "example.lifecycle", Version: version, API: "1.0.0", Name: "生命周期", Author: "测试", Server: "server.js", Lifecycle: hooks, Permissions: []string{"storage.write"}, Contributes: []plugin.Contribution{{ID: "run", Kind: "tool", Title: "调用"}}}
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	manifest, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	for name, raw := range map[string][]byte{"manifest.json": manifest, "server.js": []byte(code)} {
		w, err := z.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = w.Write(raw); err != nil {
			t.Fatal(err)
		}
	}
	if err = z.Close(); err != nil {
		t.Fatal(err)
	}
	p, err := plugin.ReadPackage(buf.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func TestPluginHookUpgradeAndTasks(t *testing.T) {
	f := lifecycleFixture(t)
	admin, _ := f.account("alice")
	b, account := f.account("bobby")
	user := str(account["user"].(object)["id"])
	s := f.handler.(*Server)
	const id = "example.lifecycle"
	const url = "/api/v1/plugins/" + id
	const active = `export function activate(sdk){
        sdk.every(1000,async()=>{
            try{await sdk.storage.get('private');throw new Error('未限制读权限')}catch(e){if(e.message!=='宿主拒绝调用') throw e}
            await sdk.storage.set('tick',(await sdk.config()).marker);
        });
        return {invoke(){return 'ok'}}
    }`
	v1 := lifecyclePackage(t, "1.0.0", `export function install(sdk,e){
        if(e.id!=='example.lifecycle'||e.previousVersion!==null||e.version!=='1.0.0'||Object.keys(sdk).join()!=='onDispose') throw new Error();
    }
    export function upgrade(){throw new Error()}`+active, "install", "upgrade")
	check(t, f.installPlugin(b, v1.Archive), 403)
	check(t, f.installPlugin(admin, lifecyclePackage(t, "1.0.0", `export function install(s){s.onDispose(()=>{throw new Error()})}`, "install").Archive), 400)
	if _, err := s.plugins.Archive(t.Context(), id, "1.0.0"); err == nil {
		t.Fatal("预检失败仍保存版本")
	}
	check(t, f.installPlugin(admin, v1.Archive), 200)
	check(t, f.request("PUT", url, b, object{"enabled": true, "config": object{"marker": "bobby"}, "grants": v1.Manifest.Permissions}), 200)
	state := func() plugin.State {
		t.Helper()
		st, err := s.plugins.Get(t.Context(), user, id)
		if err != nil {
			t.Fatal(err)
		}
		return st
	}
	open := func() *plugin.Session {
		t.Helper()
		r := httptest.NewRequest("GET", "/", nil)
		r = r.WithContext(context.WithValue(t.Context(), authContextKey{}, &principal{UserID: user}))
		session, err := s.pluginSession(r, state())
		if err != nil {
			t.Fatal(err)
		}
		return session
	}
	original := state()
	old := open()
	for _, source := range []string{active, `export function upgrade(s){return s.storage.set('a',1)}`, `export function upgrade(){throw new Error('sensitive')}`} {
		bad := lifecyclePackage(t, "1.1.0", source, "upgrade")
		res := f.installPlugin(admin, bad.Archive)
		check(t, res, 400)
		if strings.Contains(res.Body.String(), "sensitive") || state().Revision != original.Revision || open() != old || !old.Alive() {
			t.Fatal("失败升级干扰旧版本或泄露异常")
		}
		if _, err := s.plugins.Archive(t.Context(), id, "1.1.0"); err == nil {
			t.Fatal("失败升级留下版本")
		}
	}
	deadline := time.Now().Add(4 * time.Second)
	for {
		var value string
		err := f.db.QueryRow(`SELECT value FROM plugin_storage WHERE user_id=? AND plugin_id=? AND key='tick'`, user, id).Scan(&value)
		if err == nil && value == `"bobby"` {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("后台任务未按授权账号写入", err, value)
		}
		time.Sleep(30 * time.Millisecond)
	}
	v2 := lifecyclePackage(t, "1.1.0", `export function install(){throw new Error()}
        export function upgrade(s,e){if(e.previousVersion!=='1.0.0'||e.version!=='1.1.0')throw new Error()}`+active, "install", "upgrade")
	s.bundle.Samples[id] = v2
	check(t, f.request("POST", "/api/v1/plugin-admin/catalog/install", admin, object{"id": id, "version": "1.1.0", "sha256": v2.Digest}), 200)
	if old.Alive() || state().Previous != "1.0.0" {
		t.Fatal("升级未撤销旧进程")
	}
	next := open()
	check(t, f.request("POST", "/api/v1/plugin-admin/"+id+"/rollback", admin, nil), 200)
	if next.Alive() || state().Manifest.Version != "1.0.0" {
		t.Fatal("回滚未关闭升级后的任务")
	}
	restored := open()
	check(t, f.request("PUT", url, b, object{"enabled": false}), 200)
	if restored.Alive() {
		t.Fatal("停用未关闭任务")
	}
}

func TestPluginHookLegacyWithoutRuntime(t *testing.T) {
	f := setupConfig(t, func(c *config.Config) { c.DenoPath = filepath.Join(t.TempDir(), "missing.exe") })
	admin, _ := f.account("alice")
	check(t, f.installPlugin(admin, lifecyclePackage(t, "1.0.0", `throw new Error()`).Archive), 200)
	check(t, f.installPlugin(admin, lifecyclePackage(t, "1.0.1", `throw new Error()`, "install").Archive), 200)
	check(t, f.installPlugin(admin, lifecyclePackage(t, "1.0.2", `export function upgrade(){}`, "upgrade").Archive), 400)
}

func TestPluginTaskFailureRecovery(t *testing.T) {
	f := lifecycleFixture(t)
	admin, account := f.account("alice")
	user := str(account["user"].(object)["id"])
	s := f.handler.(*Server)
	p := lifecyclePackage(t, "1.0.0", `export function activate(sdk){sdk.every(1000,()=>{throw new Error()});return {invoke(){}}}`)
	check(t, f.installPlugin(admin, p.Archive), 200)
	check(t, f.request("PUT", "/api/v1/plugins/"+p.Manifest.ID, admin, object{"enabled": true, "grants": p.Manifest.Permissions}), 200)
	st, err := s.plugins.Get(t.Context(), user, p.Manifest.ID)
	if err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("GET", "/", nil).WithContext(context.WithValue(t.Context(), authContextKey{}, &principal{UserID: user}))
	session, err := s.pluginSession(r, st)
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-session.Done():
	case <-time.After(4 * time.Second):
		t.Fatal("任务失败未退出")
	}
	u := s.pluginUsers[user]
	deadline := time.Now().Add(time.Second)
	for {
		u.mu.Lock()
		released := len(u.sessions) == 0 && len(u.roots) == 0 && u.failed[p.Manifest.ID] == st.Revision
		u.mu.Unlock()
		if released {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("崩溃未清理注册表")
		}
		time.Sleep(10 * time.Millisecond)
	}
	retry, err := s.pluginSession(r, st)
	if err != nil || retry == session {
		t.Fatal("崩溃后不能重试", err)
	}
}
