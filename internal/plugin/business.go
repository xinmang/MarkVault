package plugin

import "net/url"

// Business 只提供当前调用者可用的业务操作，不暴露路由、响应写入器或数据库。
// 列表筛选和分页沿用 REST 参数约定，不继承调用工具的外层请求参数。
type Business interface {
	Account() (map[string]any, error)
	Search(query, limit string) (map[string]any, error)
	ListBookmarks(url.Values) (map[string]any, error)
	GetBookmark(id string) (map[string]any, error)
	CreateBookmark(fields map[string]any) (map[string]any, error)
	UpdateBookmark(id string, fields map[string]any) (map[string]any, error)
	DeleteBookmark(id string) error
	RestoreBookmark(id string) (map[string]any, error)
	ListTags() (map[string]any, error)
	GetTag(id string) (map[string]any, error)
	CreateTag(fields map[string]any) (map[string]any, error)
	UpdateTag(id string, fields map[string]any) (map[string]any, error)
	DeleteTag(id string) error
	ListTabGroups(url.Values) (map[string]any, error)
	ListBookmarkNotes(id string, page url.Values) (map[string]any, error)
	AddBookmarkNote(id string, fields map[string]any) (map[string]any, error)
	ListTabNotes(id string, page url.Values) (map[string]any, error)
	AddTabNote(id string, fields map[string]any) (map[string]any, error)
}
