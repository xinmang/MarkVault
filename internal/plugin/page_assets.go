package plugin

import (
	"bytes"
	"encoding/base64"
	"encoding/xml"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"net/url"
	"path"
	"strings"
	"unicode/utf8"
)

const (
	maxPageFile       = 2 << 20
	maxPageBytes      = 8 << 20
	maxPageReferences = 64
)

// 每次编译独立计费。重复使用同一文件也会增加最终文档大小。
type pageAssets struct {
	files        map[string][]byte
	count, total int
}

// 按引用文件所在目录解析，不能用带根的路径清理来截断越界的 ..。
func (a *pageAssets) read(from, ref string, extensions ...string) (string, []byte, error) {
	a.count++
	if a.count > maxPageReferences {
		return "", nil, errors.New("页面资源引用超过 64 次")
	}
	ref = strings.TrimSpace(ref)
	if len(ref) > 1024 || strings.ContainsAny(ref, "?#") {
		return "", nil, fmt.Errorf("%s 的资源路径过长或含查询、片段", from)
	}
	decoded, err := url.PathUnescape(ref)
	if err != nil || decoded == "" || !utf8.ValidString(decoded) || strings.HasPrefix(decoded, "/") ||
		strings.ContainsAny(decoded, "\\:%?#\x00\r\n\t") || strings.HasSuffix(decoded, "/") || path.Base(decoded) == "." || path.Base(decoded) == ".." {
		return "", nil, fmt.Errorf("%s 需要包内相对路径: %q", from, ref)
	}
	name := path.Join(path.Dir(from), decoded)
	if !SafePath(name) || !Has(extensions, strings.ToLower(path.Ext(name))) {
		return "", nil, fmt.Errorf("%s 引用的路径或文件类型无效: %q", from, ref)
	}
	raw, ok := a.files[name]
	if !ok || len(raw) == 0 {
		return "", nil, fmt.Errorf("%s 引用的资源不存在或为空: %s", from, name)
	}
	a.total += len(raw)
	if len(raw) > maxPageFile || a.total > maxPageBytes {
		return "", nil, fmt.Errorf("页面资源大小超限: %s", name)
	}
	return name, raw, nil
}

func pageText(name string, raw []byte) (string, error) {
	if !utf8.Valid(raw) || bytes.IndexByte(raw, 0) >= 0 {
		return "", fmt.Errorf("页面资源应为 UTF-8 文本: %s", name)
	}
	return strings.TrimPrefix(string(raw), "\ufeff"), nil
}

func (a *pageAssets) imageURL(from, ref string) (string, error) {
	if len(ref) >= 11 && strings.EqualFold(ref[:11], "data:image/") {
		return ref, nil
	}
	name, raw, err := a.read(from, ref, ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg")
	if err != nil {
		return "", err
	}
	kind := strings.ToLower(path.Ext(name)[1:])
	valid := false
	switch kind {
	case "svg":
		valid = validPageSVG(raw)
		kind = "svg+xml"
	case "webp":
		valid = len(raw) >= 20 && http.DetectContentType(raw) == "image/webp"
	default:
		if kind == "jpg" {
			kind = "jpeg"
		}
		cfg, format, err := image.DecodeConfig(bytes.NewReader(raw))
		valid = err == nil && format == kind && cfg.Width > 0 && cfg.Height > 0
	}
	if !valid {
		return "", fmt.Errorf("图片格式与扩展名不匹配或图片无效: %s", name)
	}
	return "data:image/" + kind + ";base64," + base64.StdEncoding.EncodeToString(raw), nil
}

// SVG 仅作图片数据返回，绝不把标签拼入 HTML。
func validPageSVG(raw []byte) bool {
	d := xml.NewDecoder(bytes.NewReader(raw))
	depth, root := 0, false
	for {
		token, err := d.Token()
		if err != nil {
			return err == io.EOF && root && depth == 0
		}
		switch t := token.(type) {
		case xml.StartElement:
			if depth == 0 {
				if root || t.Name.Local != "svg" {
					return false
				}
				root = true
			}
			depth++
			if depth > 128 {
				return false
			}
		case xml.EndElement:
			depth--
		case xml.CharData:
			if depth == 0 && len(bytes.TrimSpace(t)) != 0 {
				return false
			}
		}
	}
}
