package plugin

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/html"
)

var ErrPageNotFound = errors.New("不是已声明的沙盒页面入口")

func isPageContribution(c Contribution) bool {
	return Has([]string{"page", "panel", "action", "background"}, c.Kind)
}

// ValidatePageAssets 供打包、目录审核和安装预检共用。相同页面只编译一次，输出不写回 ZIP。
func (p *Package) ValidatePageAssets() error {
	seen := make(map[string]bool)
	for _, c := range p.Manifest.Contributes {
		if !isPageContribution(c) || seen[c.Entry] {
			continue
		}
		if _, err := p.PageHTML(c.Entry); err != nil {
			return fmt.Errorf("页面 %s: %w", c.Entry, err)
		}
		seen[c.Entry] = true
	}
	return nil
}

// PageHTML 只编译清单中声明的沙盒入口，不修改原包、摘要或版本。
func (p *Package) PageHTML(entry string) ([]byte, error) {
	for _, c := range p.Manifest.Contributes {
		if c.Entry == entry && isPageContribution(c) && SafePath(entry) {
			if _, ok := p.Files[entry]; !ok {
				return nil, ErrPageNotFound
			}
			return (&pageAssets{files: p.Files}).compile(entry)
		}
	}
	return nil, ErrPageNotFound
}

// 用分词器定位资源，未替换的标签和文本按原始字节输出，避免重排自包含页面。
func (a *pageAssets) compile(entry string) ([]byte, error) {
	raw := a.files[entry]
	if len(raw) == 0 || len(raw) > maxPageFile {
		return nil, errors.New("页面入口为空或超过 2 MiB")
	}
	if !utf8.Valid(raw) || bytes.IndexByte(raw, 0) >= 0 {
		return nil, errors.New("页面入口应为 UTF-8 文本")
	}
	a.total = len(raw)
	z := html.NewTokenizer(bytes.NewReader(raw))
	var out bytes.Buffer
	var inStyle, externalScript bool
	offset := 0
	for {
		kind := z.Next()
		if kind == html.ErrorToken {
			if z.Err() != io.EOF {
				return nil, z.Err()
			}
			if externalScript || offset != len(raw) {
				return nil, errors.New("页面标签未闭合")
			}
			return out.Bytes(), nil
		}
		// TagName() 和 TagAttr() 会改写分词器自己的缓冲区，原文从输入切片取。
		end := offset + len(z.Raw())
		part := raw[offset:end]
		offset = end
		switch kind {
		case html.StartTagToken, html.SelfClosingTagToken:
			name, more := z.TagName()
			t := html.Token{Type: kind, Data: string(name)}
			for more {
				if len(t.Attr) >= 128 {
					return nil, errors.New("单个标签属性超过 128 个")
				}
				key, val, next := z.TagAttr()
				t.Attr = append(t.Attr, html.Attribute{Key: string(key), Val: string(val)})
				more = next
			}
			inStyle = t.Data == "style"
			replacement, err := a.tag(entry, t)
			if err != nil {
				return nil, err
			}
			if replacement != "" {
				part = []byte(replacement)
				externalScript = t.Data == "script" && hasAttr(t, "src")
			}
		case html.TextToken:
			if externalScript && len(bytes.TrimSpace(part)) != 0 {
				return nil, errors.New("带 src 的脚本不能同时包含正文")
			}
			if inStyle {
				css, err := a.stylesheet(entry, string(part))
				if err != nil {
					return nil, err
				}
				part = []byte(css)
			}
		case html.EndTagToken:
			inStyle, externalScript = false, false
		}
		if len(part) > maxPageBytes-out.Len() {
			return nil, errors.New("内联页面超过 8 MiB")
		}
		out.Write(part)
	}
}

func hasAttr(t html.Token, key string) bool {
	for _, attr := range t.Attr {
		if attr.Key == key {
			return true
		}
	}
	return false
}

func (a *pageAssets) tag(entry string, t html.Token) (string, error) {
	changed := false
	var target, rel string
	var hasTarget bool
	var attrs []html.Attribute
	for _, attr := range t.Attr {
		switch {
		case attr.Key == "style":
			css, err := a.stylesheet(entry, attr.Val)
			if err != nil {
				return "", err
			}
			if css != attr.Val {
				attr.Val, changed = css, true
			}
		case attr.Key == "srcset" && (t.Data == "img" || t.Data == "source"):
			return "", errors.New("不支持 srcset，请使用 img src")
		case attr.Key == "src" && (t.Data == "script" || t.Data == "img"), attr.Key == "href" && t.Data == "link":
			hasTarget, target = true, strings.TrimSpace(attr.Val)
			continue
		case attr.Key == "rel" && t.Data == "link":
			rel = strings.TrimSpace(attr.Val)
			continue
		}
		attrs = append(attrs, attr)
	}
	t.Attr = attrs
	if !hasTarget {
		if t.Data == "link" && strings.EqualFold(rel, "stylesheet") {
			return "", errors.New("样式表缺少 href")
		}
		if changed {
			return t.String(), nil
		}
		return "", nil
	}
	if t.Data == "img" || strings.EqualFold(rel, "icon") {
		uri, err := a.imageURL(entry, target)
		if err != nil {
			return "", err
		}
		if !changed && uri == target {
			return "", nil
		}
		if t.Data == "img" {
			t.Attr = append(attrs, html.Attribute{Key: "src", Val: uri})
		} else {
			t.Attr = append(attrs, html.Attribute{Key: "rel", Val: rel}, html.Attribute{Key: "href", Val: uri})
		}
		return t.String(), nil
	}
	if hasAttr(t, "integrity") {
		return "", errors.New("内联资源不支持 integrity")
	}
	if t.Data == "script" {
		if t.Type == html.SelfClosingTagToken {
			return "", errors.New("脚本需要显式结束标签")
		}
		name, raw, err := a.read(entry, target, ".js", ".mjs")
		if err != nil {
			return "", err
		}
		js, err := pageText(name, raw)
		if err != nil {
			return "", err
		}
		if strings.Contains(strings.ToLower(js), "</script") {
			return "", fmt.Errorf("%s 含有脚本结束标签，无法安全内联", name)
		}
		return t.String() + js, nil
	}
	if !strings.EqualFold(rel, "stylesheet") {
		return "", errors.New("只支持 link rel=stylesheet 或 icon")
	}
	name, raw, err := a.read(entry, target, ".css")
	if err != nil {
		return "", err
	}
	css, err := pageText(name, raw)
	if err != nil {
		return "", err
	}
	if strings.Contains(strings.ToLower(css), "</style") {
		return "", fmt.Errorf("%s 含有样式结束标签，无法安全内联", name)
	}
	css, err = a.stylesheet(name, css)
	if err != nil {
		return "", err
	}
	t.Type, t.Data = html.StartTagToken, "style"
	return t.String() + css + "</style>", nil
}
