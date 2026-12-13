package plugin

import (
	"errors"
	"fmt"
	"strings"
)

// 仅识别静态 url()，跳过注释和字符串；不展开导入或解释 CSS 转义的文件名。
func (a *pageAssets) stylesheet(from, css string) (string, error) {
	var out strings.Builder
	start := 0
	for i := 0; i < len(css); {
		switch {
		case strings.HasPrefix(css[i:], "/*"):
			end := strings.Index(css[i+2:], "*/")
			if end < 0 {
				return "", fmt.Errorf("%s 的 CSS 注释未闭合", from)
			}
			i += end + 4
		case css[i] == '\'' || css[i] == '"':
			end, err := cssStringEnd(css, i)
			if err != nil {
				return "", fmt.Errorf("%s: %w", from, err)
			}
			i = end
		case css[i] == '\\':
			return "", fmt.Errorf("%s 不支持字符串外的 CSS 转义", from)
		case css[i] == '@' || cssNameByte(css[i]):
			begin := i
			i++
			for i < len(css) && cssNameByte(css[i]) {
				i++
			}
			word := css[begin:i]
			if strings.EqualFold(word, "@import") {
				return "", fmt.Errorf("%s 不支持 @import，请先合并样式", from)
			}
			if i == len(css) || css[i] != '(' {
				continue
			}
			if strings.EqualFold(word, "image-set") || strings.EqualFold(word, "-webkit-image-set") || strings.EqualFold(word, "src") {
				return "", fmt.Errorf("%s 不支持 CSS 函数 %s", from, word)
			}
			if !strings.EqualFold(word, "url") {
				continue
			}
			ref, end, err := cssURL(css, i+1)
			if err != nil {
				return "", fmt.Errorf("%s: %w", from, err)
			}
			i = end
			if strings.HasPrefix(ref, "#") || len(ref) >= 5 && strings.EqualFold(ref[:5], "data:") {
				continue
			}
			uri, err := a.imageURL(from, ref)
			if err != nil {
				return "", err
			}
			out.WriteString(css[start:begin])
			out.WriteString(`url("` + uri + `")`)
			start = end
			if out.Len() > maxPageBytes {
				return "", errors.New("内联样式过大")
			}
		default:
			i++
		}
	}
	if start == 0 {
		return css, nil
	}
	out.WriteString(css[start:])
	return out.String(), nil
}

func cssNameByte(b byte) bool {
	return b >= 'a' && b <= 'z' || b >= 'A' && b <= 'Z' || b >= '0' && b <= '9' || b == '-' || b == '_' || b >= 128
}

func cssStringEnd(s string, start int) (int, error) {
	for i := start + 1; i < len(s); i++ {
		switch s[i] {
		case '\\':
			i++
		case s[start]:
			return i + 1, nil
		}
	}
	return 0, errors.New("CSS 字符串未闭合")
}

func cssURL(s string, start int) (string, int, error) {
	const spaces = " \t\r\n\f"
	start = len(s) - len(strings.TrimLeft(s[start:], spaces))
	var ref string
	var end int
	if start < len(s) && (s[start] == '\'' || s[start] == '"') {
		var err error
		end, err = cssStringEnd(s, start)
		if err != nil {
			return "", 0, err
		}
		ref = s[start+1 : end-1]
		end = len(s) - len(strings.TrimLeft(s[end:], spaces))
	} else {
		close := strings.IndexByte(s[start:], ')')
		if close < 0 {
			return "", 0, errors.New("CSS url() 未闭合")
		}
		end = start + close
		ref = strings.TrimRight(s[start:end], spaces)
		if strings.ContainsAny(ref, spaces+`"'(`) {
			return "", 0, errors.New("CSS url() 路径无效")
		}
	}
	if end >= len(s) || s[end] != ')' || ref == "" {
		return "", 0, errors.New("CSS url() 格式无效")
	}
	return ref, end + 1, nil
}
