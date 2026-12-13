package plugin

import (
	"os"
	"path/filepath"
	"testing"
)

// 模拟挂载盘冷启动。旧的两秒探测会误判，并使实例一直禁用脚本插件。
func TestRuntimeSlowVersionProbe(t *testing.T) {
	path := filepath.Join(t.TempDir(), "deno")
	if NewRuntime(path).Available() {
		t.Fatal("缺少运行时仍被判定可用")
	}
	probe := func(script string) bool {
		t.Helper()
		if err := os.WriteFile(path, []byte("#!/bin/sh\n[ \"$1\" = --version ] || exit 2\n"+script+"\n"), 0700); err != nil {
			t.Fatal(err)
		}
		return NewRuntime(path).Available()
	}
	if probe("echo 'deno " + DenoVersion + "0 (wrong)'") {
		t.Fatal("接受了前缀相同的错误版本")
	}
	if !probe("sleep 2.5\necho 'deno " + DenoVersion + " (stable)'") {
		t.Fatal("在启动时限内返回的正确版本被误判为不可用")
	}
}
