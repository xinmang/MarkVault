package server

import (
	"net/http"
	"net/url"

	"markvault/internal/plugin"
)

// business 绑定已认证的调用上下文。业务方法显式接收资源 ID、字段和筛选条件，
// REST 处理器和工具共享权限、事务、数据归属和返回字段规则。
type business struct {
	server  *Server
	request *http.Request
}

var _ plugin.Business = business{}

func (s *Server) business(r *http.Request) business { return business{s, r} }

func (b business) ListBookmarks(q url.Values) (object, error) { return b.listBookmarks(q, false) }
func (b business) CreateBookmark(fields object) (object, error) {
	return b.server.saveBookmark(b.request, fields, true)
}
func (b business) ListTags() (object, error)               { return b.listTags("") }
func (b business) CreateTag(fields object) (object, error) { return b.writeTag("", fields, true) }
func (b business) UpdateTag(id string, fields object) (object, error) {
	return b.writeTag(id, fields, false)
}
func (b business) ListTabGroups(q url.Values) (object, error) { return b.listGroups(q, false) }
func (b business) ListBookmarkNotes(id string, q url.Values) (object, error) {
	return b.listNotes(bookmarkNotes, id, q)
}
func (b business) AddBookmarkNote(id string, fields object) (object, error) {
	return b.addNote(bookmarkNotes, id, fields)
}
func (b business) ListTabNotes(id string, q url.Values) (object, error) {
	return b.listNotes(tabNotes, id, q)
}
func (b business) AddTabNote(id string, fields object) (object, error) {
	return b.addNote(tabNotes, id, fields)
}
