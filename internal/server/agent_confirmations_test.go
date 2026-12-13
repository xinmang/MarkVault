package server

import (
	"archive/zip"
	"bytes"
	"context"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"markvault/internal/config"
	"markvault/internal/plugin"
)

func TestAgentConfirmationBatchRollback(t *testing.T) {
	f := setup(t)
	_, login := f.account("alice")
	uid := str(login["user"].(object)["id"])
	r := httptest.NewRequest("POST", "/api/v1/agent/chat", nil)
	r = r.WithContext(context.WithValue(r.Context(), authContextKey{}, &principal{UserID: uid}))
	batch := agentConfirmations{server: f.handler.(*Server), request: r, agentID: "markvault.agent"}
	calls := []modelCall{
		{ID: "first", Name: "markvault_create_bookmark", Arguments: object{"title": "一", "url": "https://example.com/1", "confirm": false}},
		{ID: "second", Name: "markvault_create_bookmark", Arguments: object{"title": "二", "url": "https://example.com/2"}},
	}
	if _, err := f.db.Exec(`INSERT INTO agent_pending_actions(id,user_id,tool_call_id,tool_name,arguments_json,title,summary,expires_at)
		VALUES('expired',?,'old','old','{}','旧','旧','2000-01-01')`, uid); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Exec(`CREATE TRIGGER reject_second BEFORE INSERT ON agent_pending_actions
		WHEN NEW.tool_call_id='second' BEGIN SELECT RAISE(ABORT, '拒绝第二条'); END`); err != nil {
		t.Fatal(err)
	}
	if actions, err := batch.save(calls); err == nil || !strings.Contains(err.Error(), "拒绝第二条") || len(actions) != 0 {
		t.Fatalf("写入失败仍返回凭证或未触发第二次写入 %v %v", actions, err)
	}
	var count, matching int
	if err := f.db.QueryRow(`SELECT COUNT(*), COUNT(*) FILTER (WHERE id='expired') FROM agent_pending_actions`).Scan(&count, &matching); err != nil || count != 1 || matching != 1 {
		t.Fatalf("写入与清理没有同时回滚 %d %d %v", count, matching, err)
	}
	if _, err := f.db.Exec(`DROP TRIGGER reject_second`); err != nil {
		t.Fatal(err)
	}
	actions, err := batch.save(calls)
	if err != nil || len(actions) != 2 || actions[0].ID != "first" || actions[1].ID != "second" || actions[0].Token == actions[1].Token || actions[0].ExpiresAt != actions[1].ExpiresAt {
		t.Fatalf("站内批次的顺序、凭证或有效期错误 %v %v", actions, err)
	}
	if err := f.db.QueryRow(`SELECT COUNT(*), COUNT(*) FILTER (WHERE plugin_id='markvault.tools' AND agent_id='markvault.agent' AND arguments_json NOT LIKE '%confirm%') FROM agent_pending_actions`).Scan(&count, &matching); err != nil || count != 2 || matching != 2 {
		t.Fatalf("站内来源或参数错误 %d %d %v", count, matching, err)
	}
}

func TestPluginAgentConfirmationBatch(t *testing.T) {
	path := os.Getenv("MARKVAULT_DENO_PATH")
	if path == "" {
		path, _ = filepath.Abs("../../.data/tools/deno/deno.exe")
	}
	if !plugin.NewRuntime(path).Available() {
		t.Skip("Deno 运行时不可用")
	}
	f := setupConfig(t, func(c *config.Config) { c.DenoPath = path })
	token, _ := f.account("alice")
	const id = "example.assistant"
	manifest := plugin.Manifest{ID: id, Name: "测试助手", Version: "1.0.0", API: "1.0.0", Author: "测试", Server: "server.js", Permissions: []string{},
		Contributes: []plugin.Contribution{{ID: "chat", Kind: "agent", Title: "建议"}, {ID: "run", Kind: "tool", Title: "测试工具"}}}
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	for name, text := range map[string]string{"manifest.json": mustJSON(manifest), "server.js": `export function activate() {
		return {invoke(method, args) {
			if (method === 'run') return '已执行';
			return JSON.parse(args.messages[0].content);
		}};
	}`} {
		w, err := z.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = w.Write([]byte(text)); err != nil {
			t.Fatal(err)
		}
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	check(t, f.installPlugin(token, buf.Bytes()), 200)
	state := data(t, f.request("PUT", "/api/v1/plugins/"+id, token, object{"enabled": true, "grants": []string{}}), 200)
	const chat = "/api/v1/agent/chat"
	ask := func(value any) *httptest.ResponseRecorder {
		return f.request("POST", chat, token, object{"agentId": id + "/chat", "messages": []object{{"role": "user", "content": mustJSON(value)}}})
	}
	text := data(t, ask("普通回复"), 200)
	if text["message"].(object)["content"] != "普通回复" || len(text["pending_actions"].([]any)) != 0 {
		t.Fatal(text)
	}
	first := object{"id": "伪造", "plugin_id": "伪造", "name": "markvault_get_account", "arguments": object{}}
	for _, invalid := range []any{false, object{"name": "missing", "arguments": object{}}, object{"name": "markvault_create_bookmark", "arguments": object{}}, object{"name": "markvault_get_account", "arguments": false}} {
		check(t, ask(object{"calls": []any{first, invalid}}), 400)
	}
	tooMany := make([]object, 21)
	for i := range tooMany {
		tooMany[i] = first
	}
	check(t, ask(object{"calls": tooMany}), 400)
	var count int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM agent_pending_actions").Scan(&count); err != nil || count != 0 {
		t.Fatalf("无效建议部分写入 %d %v", count, err)
	}
	second := object{"name": pluginToolName(id, "run"), "arguments": object{"confirm": true}, "confirmation_token": "伪造"}
	reply := data(t, ask(object{"content": "请确认", "calls": []object{first, second}}), 200)
	cards := reply["pending_actions"].([]any)
	if len(cards) != 2 || reply["model"] != id+"/chat" || reply["message"].(object)["content"] != "请确认" {
		t.Fatal(reply)
	}
	for i, item := range cards {
		card := item.(object)
		if card["id"] == "伪造" || card["confirmation_token"] == "伪造" || card["arguments"].(object)["confirm"] != nil || card["plugin_id"] != nil || card["agent_id"] != nil || card["plugin_revision"] != nil {
			t.Fatal(card)
		}
		var tool, agent, revision, args, expiry string
		if err := f.db.QueryRow(`SELECT plugin_id,agent_id,plugin_revision,arguments_json,expires_at FROM agent_pending_actions WHERE id=? AND tool_call_id=?`, card["confirmation_token"], card["id"]).Scan(&tool, &agent, &revision, &args, &expiry); err != nil {
			t.Fatal(err)
		}
		expires, err := time.Parse(time.RFC3339Nano, expiry)
		if err != nil || time.Until(expires) < 9*time.Minute || time.Until(expires) > 10*time.Minute || card["expires_at"] != expiry || agent != id || args != "{}" {
			t.Fatalf("凭证来源、参数或过期时间错误 %s %s %s", agent, args, expiry)
		}
		if i == 0 && (tool != "markvault.tools" || revision != "") || i == 1 && (tool != id || revision != state["revision"]) {
			t.Fatalf("工具来源或版本错误 %s %s", tool, revision)
		}
	}
	if err := f.db.QueryRow(`SELECT COUNT(*) FROM agent_usage_events WHERE kind='tool'`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("提议阶段执行或统计了工具 %d %v", count, err)
	}
	confirm := func(i int) *httptest.ResponseRecorder {
		return f.request("POST", chat+"/confirm", token, object{"confirmation_token": cards[i].(object)["confirmation_token"]})
	}
	check(t, confirm(1), 200)
	check(t, confirm(1), 409)
	// 模拟确认期间工具版本变化，以及同一批次中另一张卡片过期。
	more := data(t, ask(object{"calls": []object{first, second}}), 200)["pending_actions"].([]any)
	if _, err := f.db.Exec(`UPDATE agent_pending_actions SET plugin_revision='old' WHERE id=?`, more[1].(object)["confirmation_token"]); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Exec(`UPDATE agent_pending_actions SET expires_at='2000-01-01' WHERE id=?`, more[0].(object)["confirmation_token"]); err != nil {
		t.Fatal(err)
	}
	for _, item := range more {
		check(t, f.request("POST", chat+"/confirm", token, object{"confirmation_token": item.(object)["confirmation_token"]}), 409)
	}
	if err := f.db.QueryRow(`SELECT COUNT(*) FROM agent_usage_events WHERE kind='tool'`).Scan(&count); err != nil || count != 1 {
		t.Fatalf("只有成功确认的工具应执行一次 %d %v", count, err)
	}
	check(t, f.request("PUT", "/api/v1/plugins/"+id, token, object{"enabled": false}), 200)
	check(t, confirm(0), 409)
	check(t, ask("停用"), 409)
}

func TestAgentConfirmationCardContract(t *testing.T) {
	f := setup(t)
	_, login := f.account("alice")
	uid := str(login["user"].(object)["id"])
	r := httptest.NewRequest("POST", "/api/v1/agent/chat", nil)
	r = r.WithContext(context.WithValue(r.Context(), authContextKey{}, &principal{UserID: uid}))
	s := f.handler.(*Server)
	tool := agentTool{Name: "plugin_test", Title: "写入", Write: true, PluginID: "example.tool", Revision: "1.0.0:1:2",
		Schema: object{"type": "object", "properties": object{"confirm": object{"const": true}, "title": object{"type": "string"}}, "required": []any{"confirm", "title"}}}
	batch := agentConfirmations{server: s, request: r, agentID: "markvault.agent", definitions: []agentTool{tool}}
	rounds := 0
	host := plugin.AgentHost{
		Tools: func() ([]agentTool, error) { return batch.definitions, nil },
		Model: func(_ string, messages []conversationMessage, _ []agentTool) (string, []modelCall, error) {
			rounds++
			if rounds == 1 {
				return "", []modelCall{{ID: "invalid", Name: tool.Name, Arguments: object{"confirm": true}}}, nil
			}
			if len(messages) != 2 || messages[1].CallID != "invalid" || !strings.Contains(messages[1].Content, "写操作参数无效") {
				t.Fatal("无效写操作没有反馈给模型", messages)
			}
			return "", []modelCall{{ID: "valid", Name: tool.Name, Arguments: object{"title": "测试", "confirm": false}}}, nil
		},
		Validate: validateAgentCall, Confirm: batch.save,
	}
	reply, err := s.bundle.Agent.Chat(r.Context(), host, aiSettings{Model: "test"}, nil, 2)
	if err != nil {
		t.Fatal(err)
	}
	cards := reply["pending_actions"].([]object)
	if len(cards) != 1 || cards[0]["id"] != "valid" || cards[0]["plugin_revision"] != tool.Revision || cards[0]["plugin_id"] != nil || cards[0]["arguments"].(object)["confirm"] != nil {
		t.Fatal("站内确认卡片字段错误", cards)
	}
	batch.agentID = "example.assistant"
	actions, err := batch.save([]modelCall{{Name: tool.Name, Arguments: object{"title": "测试"}}})
	if err != nil {
		t.Fatal(err)
	}
	external := s.bundle.Agent.PluginReply("example.assistant/chat", "", actions)["pending_actions"].([]object)
	if len(external) != 1 || external[0]["plugin_revision"] != nil || external[0]["plugin_id"] != nil {
		t.Fatal("第三方确认卡片泄露内部字段", external)
	}
	var n int
	if err := f.db.QueryRow(`SELECT COUNT(*) FROM agent_pending_actions WHERE plugin_id=? AND plugin_revision=?`, tool.PluginID, tool.Revision).Scan(&n); err != nil || n != 2 {
		t.Fatalf("未保存两条路径的工具版本 %d %v", n, err)
	}
}
