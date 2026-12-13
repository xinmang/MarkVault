-- 区分提议操作的助手与实际执行工具的插件，按来源撤销待确认操作。
ALTER TABLE agent_pending_actions ADD COLUMN plugin_id TEXT NOT NULL DEFAULT 'markvault.tools';
ALTER TABLE agent_pending_actions ADD COLUMN agent_id TEXT NOT NULL DEFAULT 'markvault.agent';
-- 旧记录没有插件来源，第三方工具仍由确认时的版本校验处理。
UPDATE agent_pending_actions SET plugin_id='' WHERE plugin_revision<>'';
CREATE INDEX idx_pending_tool_plugin ON agent_pending_actions(plugin_id,user_id);
CREATE INDEX idx_pending_agent_plugin ON agent_pending_actions(agent_id,user_id);
