package plugin

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/exec"
	"sync"
	"time"
)

// Session 持有单个用户插件的 Worker；调用串行，空闲期间仍处理受限的宿主请求。
type Session struct {
	ctx        context.Context
	cancel     context.CancelFunc
	cmd        *exec.Cmd
	stdin      io.WriteCloser
	encoder    *json.Encoder
	writeMu    sync.Mutex
	callMu     sync.Mutex
	mu         sync.Mutex
	broker     Broker
	callCtx    context.Context
	scope      string
	background Broker
	result     chan sessionMessage
	done       chan struct{}
	closeOnce  sync.Once
}
type sessionMessage struct {
	HasTasks bool
	Scope    string
	Type     string
	ID       int
	Method   string
	Args     map[string]any
	Value    any
}

func (r *Runtime) Open(parent context.Context, user, id, code string, broker Broker) (*Session, error) {
	return r.open(parent, parent, user, id, code, broker)
}

// OpenSession 仅在启动阶段绑定请求，成功后由注册表管理会话寿命。
func (r *Runtime) OpenSession(start context.Context, user, id, code string, broker Broker) (*Session, error) {
	return r.open(context.Background(), start, user, id, code, broker)
}

func (r *Runtime) open(parent, start context.Context, user, id, code string, broker Broker) (*Session, error) {
	ctx, cancel := context.WithCancel(parent)
	startup, finish := context.WithTimeout(start, startupTimeout)
	defer finish()
	detach := context.AfterFunc(startup, cancel)
	defer detach()
	select {
	case r.slots <- struct{}{}:
	case <-ctx.Done():
		cancel()
		return nil, ctx.Err()
	default:
		cancel()
		return nil, errors.New("插件进程配额已满")
	}
	cache, err := os.MkdirTemp("", "markvault-plugin-")
	if err != nil {
		cancel()
		<-r.slots
		return nil, err
	}
	cmd := exec.CommandContext(ctx, r.Path, "run", "--unstable-worker-options", "--no-prompt", "--no-config", "--no-lock", "--no-remote", "--no-npm", "--deny-net", "--deny-read", "--deny-write", "--deny-env", "--deny-run", "--deny-ffi", "--deny-sys", "--v8-flags=--max-old-space-size=128", "data:text/javascript;base64,"+base64.StdEncoding.EncodeToString([]byte(bootstrap)))
	cmd.Env = []string{"DENO_NO_UPDATE_CHECK=1", "DENO_NO_PROMPT=1", "DENO_DIR=" + cache}
	cmd.Stderr = io.Discard
	stdin, err := cmd.StdinPipe()
	if err != nil {
		cancel()
		os.RemoveAll(cache)
		<-r.slots
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		cancel()
		stdin.Close()
		os.RemoveAll(cache)
		<-r.slots
		return nil, err
	}
	key := user + "/" + id
	r.mu.Lock()
	if len(r.active[key]) >= 2 {
		r.mu.Unlock()
		cancel()
		stdin.Close()
		stdout.Close()
		os.RemoveAll(cache)
		<-r.slots
		return nil, errors.New("插件并发配额已满")
	}
	if r.active[key] == nil {
		r.active[key] = map[*exec.Cmd]context.CancelFunc{}
	}
	r.active[key][cmd] = cancel
	r.mu.Unlock()
	cleanup := func() {
		cancel()
		stdin.Close()
		os.RemoveAll(cache)
		<-r.slots
		r.mu.Lock()
		delete(r.active[key], cmd)
		if len(r.active[key]) == 0 {
			delete(r.active, key)
		}
		r.mu.Unlock()
	}
	if err = cmd.Start(); err != nil {
		stdout.Close()
		cleanup()
		return nil, errors.New("Deno 运行时不可用")
	}
	s := &Session{ctx: ctx, cancel: cancel, cmd: cmd, stdin: stdin, encoder: json.NewEncoder(stdin), background: broker, result: make(chan sessionMessage, 2), done: make(chan struct{})}
	go func() {
		defer close(s.done)
		defer cleanup()
		defer cmd.Wait()
		defer cmd.Process.Kill()
		scanner := bufio.NewScanner(stdout)
		scanner.Buffer(make([]byte, 4096), 1<<20)
		// 后台请求共享固定窗口，既不借用前台额度，也不刷新空闲期限。
		var window time.Time
		calls := 0
		for scanner.Scan() {
			var msg sessionMessage
			if json.Unmarshal(scanner.Bytes(), &msg) != nil {
				return
			}
			if msg.Type == "ready" && msg.HasTasks {
				window = time.Now()
			}
			if msg.Type == "rpc" {
				if msg.Scope == "" && !window.IsZero() {
					if time.Since(window) >= time.Minute {
						window, calls = time.Now(), 0
					}
					calls++
					if calls > 100 {
						return
					}
				}
				s.mu.Lock()
				b, parent := s.background, ctx
				if msg.Scope != "" {
					b = nil
					if msg.Scope == s.scope && s.broker != nil {
						b, parent = s.broker, s.callCtx
					}
				}
				s.mu.Unlock()
				rpcCtx, rpcCancel := context.WithTimeout(parent, 30*time.Second)
				stop := context.AfterFunc(ctx, rpcCancel)
				var value any
				e := errors.New("调用上下文已失效")
				if b != nil {
					value, e = b(rpcCtx, msg.Method, msg.Args)
				}
				stop()
				rpcCancel()
				response := map[string]any{"type": "response", "id": msg.ID, "value": value}
				if e != nil {
					response["error"] = "宿主拒绝调用"
				}
				if s.send(response) != nil {
					return
				}
				continue
			}
			if msg.Type != "result" && msg.Type != "ready" {
				return
			}
			select {
			case s.result <- msg:
			case <-ctx.Done():
				return
			}
		}
	}()
	if err = s.send(map[string]any{"type": "start", "persistent": true, "code": base64.StdEncoding.EncodeToString([]byte(code))}); err != nil {
		s.Close()
		return nil, err
	}
	select {
	case msg := <-s.result:
		if msg.Type == "ready" && detach() && startup.Err() == nil && s.Alive() {
			return s, nil
		}
	case <-s.done:
	case <-ctx.Done():
	}
	cancel()
	<-s.done
	if startup.Err() != nil {
		return nil, startup.Err()
	}
	return nil, errors.New("插件启动失败或超时")
}

func (s *Session) Done() <-chan struct{} { return s.done }

func (s *Session) send(v any) error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	return s.encoder.Encode(v)
}
func (s *Session) Alive() bool {
	select {
	case <-s.done:
		return false
	default:
		return s.ctx.Err() == nil
	}
}
func (s *Session) Call(ctx context.Context, method string, args map[string]any, broker Broker) (any, error) {
	// 排队等待也响应取消，避免已超时的请求继续执行写操作。
	for !s.callMu.TryLock() {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-s.done:
			return nil, errors.New("插件已停止")
		case <-time.After(5 * time.Millisecond):
		}
	}
	defer s.callMu.Unlock()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if !s.Alive() {
		return nil, errors.New("插件已停止")
	}
	s.mu.Lock()
	s.broker = broker
	s.callCtx = ctx
	s.scope = rand.Text()
	scope := s.scope
	s.mu.Unlock()
	defer func() { s.mu.Lock(); s.broker, s.callCtx = nil, nil; s.mu.Unlock() }()
	stop := context.AfterFunc(ctx, s.cancel)
	defer stop()
	if err := s.send(map[string]any{"type": "invoke", "scope": scope, "method": method, "args": args}); err != nil {
		s.cancel()
		return nil, err
	}
	select {
	case msg := <-s.result:
		if msg.Type == "result" {
			return msg.Value, ctx.Err()
		}
		return nil, errors.New("插件执行失败")
	case <-s.done:
		return nil, errors.New("插件进程已退出")
	case <-ctx.Done():
		s.cancel()
		return nil, ctx.Err()
	}
}
func (s *Session) Close() {
	s.closeOnce.Do(func() {
		// 先启动看门狗，发送和清理共同受限，管道阻塞时也能释放进程。
		timer := time.AfterFunc(time.Second, s.cancel)
		defer timer.Stop()
		if s.Alive() {
			_ = s.send(map[string]any{"type": "dispose"})
		}
		<-s.done
	})
}
