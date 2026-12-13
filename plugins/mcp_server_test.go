package plugins

import (
	"net/http/httptest"
	"strings"
	"testing"

	"markvault/internal/plugin"
)

func TestMCPResponseFormats(t *testing.T) {
	const ping = `{"jsonrpc":"2.0","id":1,"method":"ping"}`
	for _, tc := range []struct {
		name, body, accept string
		status             int
		mime, contains     string
	}{
		{"JSON", ping, "application/json, text/event-stream", 200, "application/json", `"result":{}`},
		{"事件流", ping, "text/event-stream", 200, "text/event-stream", "event: message\ndata: {"},
		{"仅通知", `{"jsonrpc":"2.0","method":"notifications/initialized"}`, "text/event-stream", 202, "", ""},
		{"批次", "[" + ping + "]", "application/json", 200, "application/json", "[{"},
		{"非法批次", "[]", "text/event-stream", 400, "application/json", "-32600"},
		{"多条输入", ping + ping, "text/event-stream", 400, "application/json", "-32700"},
		{"空输入", "", "", 400, "application/json", "-32700"},
		{"协商旧协议", `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26"}}`, "", 200, "application/json", `"protocolVersion":"2025-03-26"`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := httptest.NewRecorder()
			if err := MCP(w, strings.NewReader(tc.body), tc.accept, plugin.MCPHost{}); err != nil {
				t.Fatal(err)
			}
			if w.Code != tc.status || !strings.HasPrefix(w.Header().Get("Content-Type"), tc.mime) || !strings.Contains(w.Body.String(), tc.contains) {
				t.Fatalf("响应不符 %d %v %s", w.Code, w.Header(), w.Body.String())
			}
			if w.Code == 202 && w.Body.Len() != 0 {
				t.Fatal("通知不应返回正文")
			}
			if w.Code == 200 && w.Header().Get("MCP-Protocol-Version") != mcpVersion {
				t.Fatal("协议版本缺失")
			}
		})
	}
}
