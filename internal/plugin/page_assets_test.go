package plugin

import (
	"bytes"
	"encoding/base64"
	"errors"
	"os"
	"strings"
	"testing"
)

const pageEntry = "ui/pages/index.html"
const pageIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><circle r="4"/></svg>`

func pagePackage(t *testing.T, source string, files map[string]string) *Package {
	t.Helper()
	m := sampleManifest()
	m.Contributes = []Contribution{{ID: "demo", Kind: "page", Title: "页面", Entry: pageEntry}}
	if files == nil {
		files = map[string]string{}
	}
	files[pageEntry] = source
	p, err := ReadPackage(packageBytes(t, m, files))
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func TestPageHTMLPackageAssets(t *testing.T) {
	const src = `<!doctype html><LINK media="screen" href="../../css/main.css" REL="StyleSheet"/>
<style>.icon {background:url( ../icon.svg )}</style>
<div style="background:url('../icon.svg')"></div>
<img alt="图 &amp; 标" src="../icon.svg">
<script type="module" src="./子目录/../app%20one.js"></script>`
	const js = `document.querySelector('div').textContent = '脚本 & 样式 < 就绪';`
	const css = `/* url(ignored) */ a::before{content:"url(other)"} p{background:URL( "../ui/icon.svg" )}`
	p := pagePackage(t, src, map[string]string{"ui/icon.svg": pageIcon, "css/main.css": css, "ui/pages/app one.js": "\ufeff" + js})
	for _, kind := range []string{"page", "panel", "action", "background"} {
		p.Manifest.Contributes[0].Kind = kind
		raw, err := p.PageHTML(pageEntry)
		if err != nil {
			t.Fatal(kind, err)
		}
		uri := "data:image/svg+xml;base64," + base64.StdEncoding.EncodeToString([]byte(pageIcon))
		got := string(raw)
		if strings.Count(got, uri) != 4 || strings.Contains(got, "../") || strings.Contains(got, "app%20one.js") {
			t.Fatal(got)
		}
		for _, text := range []string{`<style media="screen">/* url(ignored) */`, `content:"url(other)"`, `<script type="module">` + js + `</script>`, `alt="图 &amp; 标"`, `src="` + uri + `"`} {
			if !strings.Contains(got, text) {
				t.Fatalf("缺少 %s\n%s", text, got)
			}
		}
	}
	if string(p.Files[pageEntry]) != src || string(p.Files["css/main.css"]) != css {
		t.Fatal("原包已被改写")
	}
	for _, name := range []string{"ui/icon.svg", "missing.html", "../index.html", "manifest.json"} {
		if _, err := p.PageHTML(name); !errors.Is(err, ErrPageNotFound) {
			t.Fatalf("接受了未声明的页面 %s", name)
		}
	}
}

func TestPageHTMLImageAndScript(t *testing.T) {
	const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
	image, err := base64.StdEncoding.DecodeString(png)
	if err != nil {
		t.Fatal(err)
	}
	// HTML 分词器与浏览器都只取第一个同名属性。
	p := pagePackage(t, `<link rel=icon href="tiny.png"><img src="tiny.png"><script src="app.js" src="missing.js"></script>`, map[string]string{
		"ui/pages/tiny.png": string(image), "ui/pages/app.js": "ok()",
	})
	raw, err := p.PageHTML(pageEntry)
	if err != nil || strings.Count(string(raw), "data:image/png;base64,"+png) != 2 || !strings.HasSuffix(string(raw), "<script>ok()</script>") {
		t.Fatalf("图片或脚本内联错误 %v %s", err, raw)
	}
}

func TestPageHTMLStandalone(t *testing.T) {
	notes, err := os.ReadFile("../../plugins/examples/notes/page.html")
	if err != nil {
		t.Fatal(err)
	}
	for _, src := range []string{string(notes), `<!DOCTYPE html><!-- <img src="missing.png"> -->
<style>body{background:url(data:image/png;base64,AA==)} svg{filter:url(#local)}</style>
<IMG src='data:image/gif;base64,AAAA'><script>const template = '<img src="x.png">'</script>`} {
		p := pagePackage(t, src, nil)
		got, err := p.PageHTML(pageEntry)
		if err != nil || !bytes.Equal(got, []byte(src)) {
			t.Fatalf("自包含页面有变化 %v", err)
		}
	}
}

func TestPageHTMLInvalidAssets(t *testing.T) {
	p := pagePackage(t, "原文", map[string]string{"ui/pages/app.js": "ok()", "ui/pages/end.js": "'</ScRiPt >'", "ui/pages/end.css": "/* </STYLE> */", "ui/pages/bad.js": "\xff", "ui/pages/bad.css": "\x00", "ui/pages/bad.png": pageIcon, "ui/pages/bad.svg": "<svg>", "ui/pages/empty.js": "", "ui/pages/import.css": `@import "theme.css";`, "ui/pages/missing.css": `body{background:url('missing.png')}`})
	for _, src := range []string{
		`<script src="https://example.com/app.js"></script>`, `<img src="//example.com/logo.png">`, `<link rel="stylesheet" href="file:///a.css">`,
		`<script src="../../../app.js"></script>`, `<script src="%2fapp.js"></script>`, `<script src="%2e%2e/%2e%2e/%2e%2e/app.js"></script>`,
		`<script src="app.js?x"></script>`, `<script src="app.js#x"></script>`, `<script src=".\app.js"></script>`, `<script src="missing.js" src="app.js"></script>`,
		`<script src="app.js">other()</script>`, `<script src="app.js">`, `<script src="app.js"/>`, `<script src="end.js"></script>`, `<script src="bad.js"></script>`, `<script src="empty.js"></script>`,
		`<link rel=stylesheet href="app.js">`, `<link rel=stylesheet href="missing.css">`, `<link rel=stylesheet href="end.css">`, `<link rel=stylesheet href="bad.css">`, `<link rel=stylesheet href="import.css">`,
		`<img src="bad.svg">`, `<img src="bad.png">`, `<img src="app.js">`, `<img src="">`, `<img srcset="x.png 1x">`, `<img src="missing.png">`,
		`<style>body{background:url(https://example.com/a.png)}</style>`, `<style>p{background:url(abc}</style>`, `<p style="background:url(//example.com/a.svg)">`,
	} {
		p.Files[pageEntry] = []byte(src)
		if raw, err := p.PageHTML(pageEntry); err == nil || raw != nil {
			t.Errorf("应拒绝 %s", src)
		}
	}
}

func TestPageHTMLBudgets(t *testing.T) {
	const script = `<script src="app.js"></script>`
	p := pagePackage(t, strings.Repeat(script, maxPageReferences), map[string]string{"ui/pages/app.js": "ok()"})
	if _, err := p.PageHTML(pageEntry); err != nil {
		t.Fatal(err)
	}
	p.Files["ui/pages/icon.svg"] = []byte(pageIcon + strings.Repeat(" ", 1700<<10))
	for _, test := range []struct{ name, body, asset string }{
		{"引用数", strings.Repeat(script, maxPageReferences+1), "ok()"},
		{"入口", strings.Repeat("x", maxPageFile+1), "ok()"},
		{"单文件", script, strings.Repeat("x", maxPageFile+1)},
		{"总量", strings.Repeat(script, 4), strings.Repeat("x", maxPageFile)},
		{"编码后大小", strings.Repeat(`<img src="icon.svg">`, 4), "ok()"},
	} {
		t.Run(test.name, func(t *testing.T) {
			p.Files[pageEntry] = []byte(test.body)
			p.Files["ui/pages/app.js"] = []byte(test.asset)
			if raw, err := p.PageHTML(pageEntry); err == nil || raw != nil {
				t.Fatal("未限制页面资源")
			}
		})
	}
}

func TestPageHTMLPackPreflight(t *testing.T) {
	p := pagePackage(t, `<h1>首页</h1>`, map[string]string{"panel.html": `<script src="missing.js"></script>`})
	p.Manifest.Contributes = append(p.Manifest.Contributes, Contribution{ID: "extra", Kind: "panel", Entry: "panel.html"})
	if err := p.ValidatePageAssets(); err == nil || !strings.Contains(err.Error(), "panel.html") || !strings.Contains(err.Error(), "missing.js") {
		t.Fatalf("未定位第二个入口的无效资源 %v", err)
	}
	p.Files["missing.js"] = []byte(`document.title = "已加载"`)
	if err := p.ValidatePageAssets(); err != nil {
		t.Fatal(err)
	}
}
