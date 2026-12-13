package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"markvault/internal/plugin"
)

func writeJSON(t *testing.T, path string, v any) {
	t.Helper()
	raw, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(path, raw, 0600); err != nil {
		t.Fatal(err)
	}
}

func makeCandidate(t *testing.T, dir, id, version string, perms []string) candidate {
	t.Helper()
	m := plugin.Manifest{ID: id, Version: version, API: "1.0.0", Name: "本地测试", Author: "测试", Permissions: perms, Contributes: []plugin.Contribution{{ID: "theme", Kind: "theme", Title: "测试"}}}
	return candidateWithFiles(t, dir, m, nil)
}

func candidateWithFiles(t *testing.T, dir string, m plugin.Manifest, files map[string]string) candidate {
	t.Helper()
	id, version := m.ID, m.Version
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	w, err := z.Create("manifest.json")
	if err != nil {
		t.Fatal(err)
	}
	if err = json.NewEncoder(w).Encode(m); err != nil {
		t.Fatal(err)
	}
	for name, body := range files {
		f, err := z.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := io.WriteString(f, body); err != nil {
			t.Fatal(err)
		}
	}
	if err = z.Close(); err != nil {
		t.Fatal(err)
	}
	name := id + "-" + version + ".zip"
	if err = os.WriteFile(filepath.Join(dir, name), buf.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	return candidate{Archive: name, ID: id, Version: version, URL: "https://github.com/example/community/releases/download/v" + version + "/" + name, Digest: fmt.Sprintf("%x", sha256.Sum256(buf.Bytes()))}
}

func TestCatalogReviewAndGenerate(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "input.json")
	base := filepath.Join(dir, "base.json")
	output := filepath.Join(dir, "new.json")
	old := makeCandidate(t, dir, "example.tools", "1.9.0", []string{"storage.read", "storage.write"})
	other := makeCandidate(t, dir, "example.other", "1.0.0", []string{})
	writeJSON(t, input, []candidate{old, other})
	if err := run([]string{"-initial", "-input", input, "-out", base}, io.Discard); err != nil {
		t.Fatal(err)
	}
	next := makeCandidate(t, dir, old.ID, "1.10.0", []string{"storage.read", "network.fetch"})
	writeJSON(t, input, []candidate{next, other})
	args := []string{"-input", input, "-base", base}
	var report bytes.Buffer
	if err := run(args, &report); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"1.9.0 → 1.10.0", "权限新增 [network.fetch]，移除 [storage.write]", "人工审核", next.Digest} {
		if !strings.Contains(report.String(), want) {
			t.Fatal("缺少审核提示", want, report.String())
		}
	}
	if err := run(append(args, "-out", output), io.Discard); err != nil {
		t.Fatal(err)
	}
	list, err := load[entry](output)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 2 || list[0].Manifest.ID != other.ID || list[1].Digest != next.Digest || list[1].Origin != "community" || list[1].URL != next.URL {
		t.Fatal("输出排序、来源或版本有误", list)
	}
	writeJSON(t, input, []candidate{other, next})
	again := filepath.Join(dir, "again.json")
	if err := run(append(args, "-out", again), io.Discard); err != nil {
		t.Fatal(err)
	}
	a, err := os.ReadFile(output)
	if err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(again)
	if err != nil || !bytes.Equal(a, b) || bytes.Contains(a, []byte(`"archive"`)) {
		t.Fatal("输出不稳定或泄露本地路径", err)
	}
	if err := run(append(args, "-out", base), io.Discard); err == nil {
		t.Fatal("允许覆盖已有目录")
	}
	unchanged, err := load[entry](base)
	if err != nil || unchanged[1].Digest != old.Digest {
		t.Fatal("基线被更改", err)
	}
}

func TestCatalogReviewPageResources(t *testing.T) {
	dir := t.TempDir()
	m := plugin.Manifest{ID: "example.assets", Version: "1.0.0", API: "1.0.0", Name: "示例", Author: "测试", Permissions: []string{},
		Contributes: []plugin.Contribution{{ID: "view", Kind: "page", Title: "页面", Entry: "index.html"}}}
	files := map[string]string{"index.html": `<link rel="stylesheet" href="style.css">`}
	input := filepath.Join(dir, "input.json")
	review := func() error {
		writeJSON(t, input, []candidate{candidateWithFiles(t, dir, m, files)})
		return run([]string{"-input", input, "-initial"}, io.Discard)
	}
	if err := review(); err == nil || !strings.Contains(err.Error(), "style.css") {
		t.Fatal("目录审核未拒绝缺少样式的页面", err)
	}
	files["style.css"] = "body { color: blue }"
	if err := review(); err != nil {
		t.Fatal(err)
	}
}

func TestCatalogReviewRejects(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "input.json")
	base := filepath.Join(dir, "base.json")
	old := makeCandidate(t, dir, "example.test", "1.0.0", []string{})
	writeJSON(t, input, []candidate{old})
	if err := run([]string{"-input", input, "-initial", "-out", base}, io.Discard); err != nil {
		t.Fatal(err)
	}
	next := makeCandidate(t, dir, old.ID, "1.0.1", []string{})
	moved := next
	moved.URL = strings.Replace(moved.URL, "/community/", "/different/", 1)
	wrong := next
	wrong.Digest = strings.Repeat("0", 64)
	wrongID := next
	wrongID.ID = "example.fake"
	wrongVersion := next
	wrongVersion.Version = "2.0.0"
	latest := next
	latest.URL = strings.Replace(next.URL, "v1.0.1", "latest", 1)
	wrongTag := next
	wrongTag.URL = strings.Replace(next.URL, "v1.0.1", "v1.2.0", 1)
	outside := next
	outside.Archive = "../outside.zip"
	other := makeCandidate(t, dir, "example.other", "1.0.1", []string{})
	sameAsset := other
	sameAsset.URL = next.URL
	invalid := next
	invalid.Archive = "invalid.zip"
	if err := os.WriteFile(filepath.Join(dir, invalid.Archive), []byte("无效 ZIP"), 0600); err != nil {
		t.Fatal(err)
	}
	for name, items := range map[string][]candidate{
		"遗漏旧插件": {other}, "重复 ID": {next, next}, "重复来源": {next, sameAsset}, "来源变更": {moved}, "摘要错误": {wrong}, "身份不符": {wrongID}, "版本不符": {wrongVersion}, "未固定标签": {latest}, "标签与清单不同": {wrongTag}, "越界路径": {outside}, "无效包": {invalid},
		"内置命名空间": {makeCandidate(t, dir, "markvault.test", "1.0.1", []string{})},
		"同版换包":   {makeCandidate(t, dir, old.ID, "1.0.0", []string{"storage.read"})},
		"降级":     {makeCandidate(t, dir, old.ID, "0.9.0", []string{})},
		"未声明权限":  {makeCandidate(t, dir, old.ID, "1.0.2", []string{"unknown"})},
	} {
		t.Run(name, func(t *testing.T) {
			writeJSON(t, input, items)
			output := filepath.Join(dir, "rejected.json")
			err := run([]string{"-input", input, "-base", base, "-out", output}, io.Discard)
			if err == nil {
				t.Fatal("无效输入未被拒绝")
			}
			if _, err = os.Stat(output); !os.IsNotExist(err) {
				t.Fatal("失败后生成了目录", err)
			}
		})
	}
}
