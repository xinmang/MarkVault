-- 全站 MCP 连接：由管理员统一配置，所有启用 MCP 客户端插件的用户共用。
-- 旧的按用户表 plugin_mcp_connections 保留不动，不自动迁移；管理员需要重新配置一次。
-- tools 保存最近一次发现的远端工具定义，定义变化时 generation 递增并清空 auto_approved。
CREATE TABLE IF NOT EXISTS plugin_site_mcp_connections (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL, transport TEXT NOT NULL,
 auth_header TEXT NOT NULL DEFAULT '', ciphertext TEXT NOT NULL DEFAULT '',
 tools TEXT NOT NULL DEFAULT '[]', selected TEXT NOT NULL DEFAULT '[]',
 auto_approved TEXT NOT NULL DEFAULT '[]', generation INTEGER NOT NULL DEFAULT 1,
 updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 全站 MCP 连接开关：默认关闭，已有实例升级后行为不变；只有管理员可以在站点设置中开启。
ALTER TABLE site_settings ADD COLUMN mcp_site_connections_enabled INTEGER NOT NULL DEFAULT 0 CHECK (mcp_site_connections_enabled IN (0, 1));
