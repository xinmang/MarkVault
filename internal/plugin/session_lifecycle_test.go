package plugin

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"markvault/internal/database"
)

func TestSessionPeriodicTask(t *testing.T) {
	r := runtimeForTest(t)
	events := make(chan string, 10)
	background := func(ctx context.Context, method string, args map[string]any) (any, error) {
		events <- args["key"].(string)
		return nil, nil
	}
	code := `export function activate(sdk){
        let count=0, aborted=false;
        const stop=sdk.every(1000, async signal=>{
            signal.addEventListener('abort',()=>{aborted=true});
            await sdk.storage.get('tick'+(++count));
        });
        sdk.onDispose(()=>sdk.storage.get('first'));
        sdk.onDispose(()=>{throw new Error()});
        sdk.onDispose(()=>sdk.storage.get('last'));
        return {async invoke(){
            await sdk.config();
            await new Promise(resolve=>setTimeout(resolve,1300));
            stop();stop();
            return aborted;
        },dispose(){return sdk.storage.get('dispose')}}
    }`
	startup, cancel := context.WithCancel(t.Context())
	s, err := r.OpenSession(startup, "alice", "example.test", code, background)
	cancel()
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ctx, finish := context.WithTimeout(t.Context(), 5*time.Second)
	defer finish()
	result, err := s.Call(ctx, "run", nil, func(ctx context.Context, method string, args map[string]any) (any, error) {
		events <- method
		return nil, nil
	})
	if err != nil || result != true {
		t.Fatal("前台调用或任务停止失败", err, result)
	}
	for _, want := range []string{"config", "tick1"} {
		select {
		case got := <-events:
			if got != want {
				t.Fatalf("期望 %s，收到 %s", want, got)
			}
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
	}
	select {
	case got := <-events:
		t.Fatal("任务停止后仍在运行", got)
	case <-time.After(1100 * time.Millisecond):
	}
	s.Close()
	for _, want := range []string{"dispose", "last", "first"} {
		select {
		case got := <-events:
			if got != want {
				t.Fatalf("期望 %s，收到 %s", want, got)
			}
		default:
			t.Fatal("未执行清理", want)
		}
	}
	if len(r.slots) != 0 || s.Alive() {
		t.Fatal("任务会话未释放")
	}
}

// 模拟宿主进程异常退出。没有 dispose 消息，也没有宿主定时器帮忙终止子进程。
func TestSessionHostPipeClosed(t *testing.T) {
	r := runtimeForTest(t)
	s, err := r.OpenSession(t.Context(), "alice", "example.test", `export function activate(sdk){sdk.every(60000,()=>{});return {invoke(){}}}`, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if err := s.stdin.Close(); err != nil {
		t.Fatal(err)
	}
	select {
	case <-s.Done():
		if len(r.slots) != 0 || s.Alive() {
			t.Fatal("宿主管道关闭后会话未释放")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("失去宿主后 Deno 仍在后台运行")
	}
}

func TestSessionTaskLimits(t *testing.T) {
	r := runtimeForTest(t)
	for _, code := range []string{
		`export function activate(s){s.every(999,()=>{})}`,
		`export function activate(s){for(let i=0;i<5;i++)s.every(1000,()=>{})}`,
		`export function activate(s){s.every(1000,()=>{});throw new Error()}`,
	} {
		s, err := r.Open(t.Context(), "alice", "example.test", code, func(context.Context, string, map[string]any) (any, error) { return nil, nil })
		if err == nil {
			s.Close()
			t.Fatal("无效注册或超额调用未被拒绝")
		}
		if len(r.slots) != 0 {
			t.Fatal("启动失败未回收槽位")
		}
	}
	broker := func(context.Context, string, map[string]any) (any, error) { return nil, nil }
	legacy, err := r.Open(t.Context(), "alice", "example.test", `export async function activate(s){for(let i=0;i<101;i++) await s.config()}`, broker)
	if err != nil {
		t.Fatal("旧插件初始化被任务限额中断", err)
	}
	legacy.Close()
	limited, err := r.Open(t.Context(), "alice", "example.test", `export function activate(s){s.every(1000,async()=>{for(let i=0;i<101;i++) await s.config()})}`, broker)
	if err != nil {
		t.Fatal(err)
	}
	defer limited.Close()
	select {
	case <-limited.Done():
	case <-time.After(4 * time.Second):
		t.Fatal("后台任务超额未退出")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 300*time.Millisecond)
	defer cancel()
	_, err = r.OpenSession(ctx, "alice", "example.test", `export function activate(){while(true){}}`, nil)
	if !errors.Is(err, context.DeadlineExceeded) || len(r.slots) != 0 {
		t.Fatal("启动取消失败", err)
	}
	s, err := r.Open(t.Context(), "alice", "example.test", `export function activate(s){s.every(1000,()=>{});return {dispose(){while(true){}}}}`, nil)
	if err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	s.Close()
	if time.Since(start) > 3*time.Second || len(r.slots) != 0 {
		t.Fatal("清理超时未回收")
	}
}

func TestSessionTaskDeadline(t *testing.T) {
	if testing.Short() {
		t.Skip("真实任务超时需要 31 秒")
	}
	r := runtimeForTest(t)
	s, err := r.Open(t.Context(), "alice", "example.test", `export function activate(s){s.every(1000,()=>{while(true){}});return {invoke(){}}}`, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	start := time.Now()
	select {
	case <-s.Done():
		if time.Since(start) < 30*time.Second || len(r.slots) != 0 {
			t.Fatal("任务提前退出或进程槽未回收")
		}
	case <-time.After(36 * time.Second):
		t.Fatal("死循环任务未按时终止")
	}
}

func TestInvalidPageUpgradeKeepsCurrentVersion(t *testing.T) {
	db, err := database.Open(t.Context(), filepath.Join(t.TempDir(), "assets.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = database.Migrate(t.Context(), db); err != nil {
		t.Fatal(err)
	}
	store := &Store{DB: db}
	current := pagePackage(t, `<h1>可用版本</h1>`, nil)
	if err = store.Install(t.Context(), "admin", current, "offline"); err != nil {
		t.Fatal(err)
	}
	next := current.Manifest
	next.Version, next.Server, next.Lifecycle = "1.1.0", "server.js", LifecycleHooks{"upgrade"}
	candidate, err := ReadPackage(packageBytes(t, next, map[string]string{
		pageEntry: `<script src="missing.js"></script>`, next.Server: `export function upgrade(){}`,
	}))
	if err != nil {
		t.Fatal(err)
	}
	// 即使没有脚本运行时，也应先报告页面资源错误。
	if err = store.Install(t.Context(), "admin", candidate, "offline"); err == nil || !strings.Contains(err.Error(), "missing.js") {
		t.Fatal("未在生命周期回调之前拒绝页面资源缺失的升级", err)
	}
	state, err := store.Get(t.Context(), "admin", next.ID)
	if err != nil || state.Manifest.Version != current.Manifest.Version || state.Previous != "" || state.Digest != current.Digest {
		t.Fatal("错误资源影响了当前版本", err)
	}
	if _, err := store.Archive(t.Context(), next.ID, next.Version); !errors.Is(err, sql.ErrNoRows) {
		t.Fatal("预检失败后不应写入候选版本", err)
	}
}

func TestHookCancellation(t *testing.T) {
	r := runtimeForTest(t)
	ctx, cancel := context.WithTimeout(t.Context(), 350*time.Millisecond)
	defer cancel()
	_, err := r.CallWithTimeout(ctx, "admin", "example.test", `export function upgrade(){while(true){}}`, "__upgrade", nil, nil, startupTimeout)
	if err == nil || ctx.Err() == nil || len(r.slots) != 0 {
		t.Fatal("升级超时未回收", err)
	}
}

// 在真实预检占用进程槽时改动代次，同时验证预检期间 SQLite 的唯一连接可用。
func TestHookConcurrentInstall(t *testing.T) {
	r := runtimeForTest(t)
	db, err := database.Open(t.Context(), filepath.Join(t.TempDir(), "lifecycle.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = database.Migrate(t.Context(), db); err != nil {
		t.Fatal(err)
	}
	store := &Store{DB: db, RuntimeAvailable: true}
	m := sampleManifest()
	p, err := ReadPackage(packageBytes(t, m, nil))
	if err != nil {
		t.Fatal(err)
	}
	if err = store.Install(t.Context(), "admin", p, "offline"); err != nil {
		t.Fatal(err)
	}
	m.Server = "server.js"
	m.Lifecycle = []string{"upgrade"}
	m.Version = "1.1.0"
	p, err = ReadPackage(packageBytes(t, m, map[string]string{m.Server: `export async function upgrade(){await new Promise(resolve=>setTimeout(resolve,1000))}`}))
	if err != nil {
		t.Fatal(err)
	}
	result := make(chan error, 1)
	go func() { result <- store.InstallWithRuntime(t.Context(), "admin", p, "offline", r) }()
	deadline := time.Now().Add(3 * time.Second)
	for len(r.slots) == 0 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	if len(r.slots) == 0 {
		t.Fatal("预检未启动")
	}
	if err = store.Admin(t.Context(), "admin", m.ID, "disable"); err != nil {
		t.Fatal(err)
	}
	if err = <-result; !errors.Is(err, ErrStateChanged) {
		t.Fatal("并发变更未阻止基于过期代次的升级", err)
	}
	st, err := store.Get(t.Context(), "admin", m.ID)
	if err != nil || st.Manifest.Version != "1.0.0" || !st.Disabled {
		t.Fatal("并发禁用状态丢失", err)
	}
}
