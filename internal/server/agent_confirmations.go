package server

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"markvault/internal/auth"
	"markvault/internal/plugin"
)

// agentConfirmations 按请求保存本轮提供给模型的工具快照，避免将旧建议绑定到新版本。
type agentConfirmations struct {
	server      *Server
	request     *http.Request
	agentID     string
	definitions []agentTool
}

func (b *agentConfirmations) tools() ([]agentTool, error) {
	definitions, err := b.server.availableTools(b.request)
	b.definitions = definitions
	return definitions, err
}

// 写工具的 confirm 只用于校验，不能作为已获得用户授权的依据。
func validateAgentCall(call modelCall, tool agentTool) error {
	args := call.Arguments
	if tool.Write {
		args = make(object, len(call.Arguments)+1)
		for key, value := range call.Arguments {
			args[key] = value
		}
		args["confirm"] = true
	}
	return validateSchema(args, tool.Schema, "arguments")
}

func (b *agentConfirmations) save(calls []modelCall) ([]plugin.AgentAction, error) {
	if len(calls) == 0 {
		return nil, nil
	}
	if b.definitions == nil {
		if _, err := b.tools(); err != nil {
			return nil, err
		}
	}
	type record struct {
		toolID, arguments string
	}
	records := make([]record, len(calls))
	actions := make([]plugin.AgentAction, len(calls))
	builtin := b.agentID == "markvault.agent"
	for i, call := range calls {
		tool, ok := findDefinition(b.definitions, call.Name)
		if !ok {
			return nil, problem(400, "Agent 插件请求了未知工具")
		}
		if err := validateAgentCall(call, tool); err != nil {
			return nil, err
		}
		args := make(object, len(call.Arguments))
		for key, value := range call.Arguments {
			if key != "confirm" {
				args[key] = value
			}
		}
		call.Arguments = args
		encoded, err := json.Marshal(args)
		if err != nil {
			return nil, err
		}
		if !builtin {
			call.ID = auth.ID()
		}
		toolID := tool.PluginID
		if toolID == "" {
			toolID = "markvault.tools"
		}
		records[i] = record{toolID, string(encoded)}
		summary, destructive := b.server.bundle.Agent.Describe(call, tool)
		actions[i] = plugin.AgentAction{
			ModelCall: call, Title: tool.Title, Summary: summary,
			Destructive: destructive, PluginRevision: tool.Revision,
		}
	}

	ctx, user := b.request.Context(), userID(b.request)
	start := time.Now()
	created, expires := utcStamp(start), utcStamp(start.Add(10*time.Minute))
	err := transaction(ctx, b.server.db, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, "DELETE FROM agent_pending_actions WHERE user_id=? AND (used_at IS NOT NULL OR expires_at<=?)", user, created); err != nil {
			return err
		}
		for i, row := range records {
			action := &actions[i]
			action.Token, action.ExpiresAt = auth.ID(), expires
			_, err := tx.ExecContext(ctx, `INSERT INTO agent_pending_actions
				(id,user_id,tool_call_id,tool_name,arguments_json,title,summary,destructive,expires_at,created_at,plugin_revision,plugin_id,agent_id)
				VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, action.Token, user, action.ID, action.Name, row.arguments, action.Title, action.Summary,
				action.Destructive, expires, created, action.PluginRevision, row.toolID, b.agentID)
			if err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return actions, nil
}

type confirmedAgentCall struct {
	name, arguments, summary, revision string
}

// 确认和取消原子地消费同一种凭证。后续工具失败也不能重复使用。
func (s *Server) consumeAgentConfirmation(r *http.Request, token string) (confirmedAgentCall, error) {
	var call confirmedAgentCall
	stamp := now()
	err := s.db.QueryRowContext(r.Context(), `UPDATE agent_pending_actions SET used_at=?
		WHERE id=? AND user_id=? AND used_at IS NULL AND expires_at>?
		RETURNING tool_name,arguments_json,summary,plugin_revision`, stamp, token, userID(r), stamp).
		Scan(&call.name, &call.arguments, &call.summary, &call.revision)
	if errors.Is(err, sql.ErrNoRows) {
		return confirmedAgentCall{}, problem(409, "操作已处理、凭证无效或过期")
	}
	return call, err
}
