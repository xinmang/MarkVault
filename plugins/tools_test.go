package plugins

import "testing"

func TestBuiltinToolHandlersMatchContract(t *testing.T) {
	seen := map[string]bool{}
	for _, tool := range Tools() {
		if seen[tool.Name] || toolHandlers[tool.Name] == nil {
			t.Errorf("工具重名或缺少执行器 %s", tool.Name)
		}
		seen[tool.Name] = true
	}
	for name := range toolHandlers {
		if !seen[name] {
			t.Errorf("执行器未登记 %s", name)
		}
	}
	if _, err := RunTool(nil, "unknown", nil); err == nil {
		t.Fatal("未知工具未被拒绝")
	}
}
