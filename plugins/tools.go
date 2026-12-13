package plugins

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strings"

	"markvault/internal/plugin"
)

// 工具名称和字段转换只在内置插件中维护。宿主按业务接口执行，不再解析操作名。
type toolHandler func(plugin.Business, object) (object, error)

var toolHandlers = map[string]toolHandler{
	"markvault_get_account": func(b plugin.Business, _ object) (object, error) { return b.Account() },
	"markvault_search": func(b plugin.Business, a object) (object, error) {
		limit := ""
		if v, ok := a["limit"]; ok {
			limit = fmt.Sprint(v)
		}
		return b.Search(str(a["query"]), limit)
	},
	"markvault_list_bookmarks": func(b plugin.Business, a object) (object, error) {
		query := pageParams(a)
		for _, key := range []string{"keyword", "sort", "pinned"} {
			if v, ok := a[key]; ok {
				query.Set(key, fmt.Sprint(v))
			}
		}
		if ids, ok := a["tag_ids"].([]any); ok {
			tags := make([]string, len(ids))
			for i, tag := range ids {
				tags[i] = str(tag)
			}
			query.Set("tags", strings.Join(tags, ","))
		}
		return b.ListBookmarks(query)
	},
	"markvault_get_bookmark":    func(b plugin.Business, a object) (object, error) { return b.GetBookmark(str(a["id"])) },
	"markvault_create_bookmark": func(b plugin.Business, a object) (object, error) { return b.CreateBookmark(toolFields(a)) },
	"markvault_update_bookmark": func(b plugin.Business, a object) (object, error) {
		return b.UpdateBookmark(str(a["id"]), toolFields(a))
	},
	"markvault_delete_bookmark": func(b plugin.Business, a object) (object, error) {
		return deletionResult(b.DeleteBookmark(str(a["id"])))
	},
	"markvault_restore_bookmark": func(b plugin.Business, a object) (object, error) { return b.RestoreBookmark(str(a["id"])) },
	"markvault_list_tags":        func(b plugin.Business, _ object) (object, error) { return b.ListTags() },
	"markvault_get_tag":          func(b plugin.Business, a object) (object, error) { return b.GetTag(str(a["id"])) },
	"markvault_create_tag":       func(b plugin.Business, a object) (object, error) { return b.CreateTag(toolFields(a)) },
	"markvault_update_tag":       func(b plugin.Business, a object) (object, error) { return b.UpdateTag(str(a["id"]), toolFields(a)) },
	"markvault_delete_tag":       func(b plugin.Business, a object) (object, error) { return deletionResult(b.DeleteTag(str(a["id"]))) },
	"markvault_list_tab_groups":  func(b plugin.Business, a object) (object, error) { return b.ListTabGroups(pageParams(a)) },
	"markvault_list_bookmark_notes": func(b plugin.Business, a object) (object, error) {
		return b.ListBookmarkNotes(str(a["id"]), pageParams(a))
	},
	"markvault_add_bookmark_note": func(b plugin.Business, a object) (object, error) {
		return b.AddBookmarkNote(str(a["id"]), toolFields(a))
	},
	"markvault_list_tab_notes": func(b plugin.Business, a object) (object, error) { return b.ListTabNotes(str(a["id"]), pageParams(a)) },
	"markvault_add_tab_note":   func(b plugin.Business, a object) (object, error) { return b.AddTabNote(str(a["id"]), toolFields(a)) },
}

func pageParams(args object) url.Values {
	query := url.Values{}
	for _, key := range []string{"page_size", "page_cursor"} {
		if v, ok := args[key]; ok {
			query.Set(key, fmt.Sprint(v))
		}
	}
	return query
}

// 业务层可消费标签等字段，不能修改模型对话或确认记录所持有的原始参数。
func toolFields(args object) object {
	fields := object{}
	for key, value := range args {
		if key != "id" && key != "confirm" {
			fields[key] = value
		}
	}
	return fields
}

func deletionResult(err error) (object, error) {
	if err != nil {
		return nil, err
	}
	return object{"message": "操作已完成"}, nil
}

func Tools() []plugin.Tool {
	var definitions []plugin.Tool
	if err := json.Unmarshal(AgentToolsJSON, &definitions); err != nil {
		panic(err)
	}
	return definitions
}

func FindTool(name string) (plugin.Tool, bool) {
	for _, definition := range Tools() {
		if definition.Name == name {
			return definition, true
		}
	}
	return plugin.Tool{}, false
}

func RunTool(b plugin.Business, name string, args object) (object, error) {
	run, ok := toolHandlers[name]
	if !ok {
		return nil, errors.New("未知工具")
	}
	return run(b, args)
}
