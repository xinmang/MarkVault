package database

import (
	"path/filepath"
	"testing"
)

func TestPluginActionSourcesMigration(t *testing.T) {
	ctx := t.Context()
	db, err := Open(ctx, filepath.Join(t.TempDir(), "migration.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	// 在临时库还原旧表结构，模拟升级前同时存在内置和第三方工具的待确认操作。
	if _, err = db.Exec(`
 DROP INDEX idx_pending_tool_plugin;
 DROP INDEX idx_pending_agent_plugin;
 ALTER TABLE agent_pending_actions DROP COLUMN plugin_id;
 ALTER TABLE agent_pending_actions DROP COLUMN agent_id;
 DELETE FROM go_migrations WHERE name='0137_plugin_action_sources.sql';
 INSERT INTO users(id,username,password_hash) VALUES('review','review','test');
 INSERT INTO agent_pending_actions(id,user_id,tool_call_id,tool_name,arguments_json,title,summary,expires_at,plugin_revision) VALUES
 ('builtin','review','call-a','markvault_create_bookmark','{}','书签','待确认','2099-01-01',''),
 ('external','review','call-b','plugin_example','{}','插件','待确认','2099-01-01','1.0.0:2:3');`); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err = Migrate(ctx, db); err != nil {
			t.Fatal(err)
		}
		var count int
		if err = db.QueryRow(`SELECT COUNT(*) FROM agent_pending_actions WHERE agent_id='markvault.agent' AND
   ((id='builtin' AND plugin_id='markvault.tools' AND plugin_revision='') OR
    (id='external' AND plugin_id='' AND plugin_revision='1.0.0:2:3'))`).Scan(&count); err != nil || count != 2 {
			t.Fatalf("升级后待确认数据不匹配，保留 %d 条，错误 %v", count, err)
		}
	}
}
