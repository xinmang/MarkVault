// markvault-catalog 只读本地材料，审核通过后按需写入新的社区目录文件。
package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"markvault/internal/plugin"
)

const maxCatalog = 1 << 20

type candidate struct {
	Archive string `json:"archive"`
	ID      string `json:"id"`
	Version string `json:"version"`
	URL     string `json:"url"`
	Digest  string `json:"sha256"`
}

type entry struct {
	Manifest plugin.Manifest `json:"manifest"`
	URL      string          `json:"url"`
	Digest   string          `json:"sha256"`
	Origin   string          `json:"origin"`
}

var release = regexp.MustCompile(`^https://github\.com/([A-Za-z0-9-]+/[A-Za-z0-9_.-]+)/releases/download/v?([0-9]+\.[0-9]+\.[0-9]+)/[A-Za-z0-9_.-]+\.zip$`)
var sha256Text = regexp.MustCompile(`^[0-9a-f]{64}$`)

func main() {
	if err := run(os.Args[1:], os.Stdout); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return
		}
		fmt.Fprintln(os.Stderr, "审核失败：", err)
		os.Exit(1)
	}
}

func run(args []string, report io.Writer) error {
	flags := flag.NewFlagSet("markvault-catalog", flag.ContinueOnError)
	input := flags.String("input", "", "本地候选清单 JSON（必填）")
	baseline := flags.String("base", "", "上次审核的社区目录 JSON")
	initial := flags.Bool("initial", false, "首次生成，无历史基线")
	out := flags.String("out", "", "可选：生成新的目录 JSON，不覆盖已有文件")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 || *input == "" || *initial == (*baseline != "") {
		return errors.New("请提供 -input，且 -initial 与 -base 必须二选一")
	}
	previous := map[string]entry{}
	if *baseline != "" {
		old, err := load[entry](*baseline)
		if err != nil {
			return fmt.Errorf("基线：%w", err)
		}
		if err = validate(old); err != nil {
			return fmt.Errorf("基线：%w", err)
		}
		for _, e := range old {
			previous[e.Manifest.ID] = e
		}
	}
	items, err := load[candidate](*input)
	if err != nil {
		return err
	}
	root, err := os.OpenRoot(filepath.Dir(*input))
	if err != nil {
		return err
	}
	defer root.Close()
	entries := make([]entry, 0, len(items))
	for i, c := range items {
		e, err := review(root, c)
		if err != nil {
			return fmt.Errorf("第 %d 项：%w", i+1, err)
		}
		entries = append(entries, e)
	}
	if err = validate(entries); err != nil {
		return err
	}
	slices.SortFunc(entries, func(a, b entry) int { return strings.Compare(a.Manifest.ID, b.Manifest.ID) })
	for _, e := range entries {
		id := e.Manifest.ID
		old, exists := previous[id]
		if exists {
			if !strings.EqualFold(repository(e), repository(old)) {
				return fmt.Errorf("%s 来源仓库变更，需人工核验迁移", id)
			}
			switch compare(e.Manifest.Version, old.Manifest.Version) {
			case -1:
				return fmt.Errorf("%s 版本低于基线", id)
			case 0:
				a, _ := json.Marshal(e.Manifest)
				b, _ := json.Marshal(old.Manifest)
				if e.Digest != old.Digest || e.URL != old.URL || !bytes.Equal(a, b) {
					return fmt.Errorf("%s 同版本的摘要、地址或清单发生变化", id)
				}
			}
		}
		from := old.Manifest.Version
		if !exists {
			from = "新增"
		}
		fmt.Fprintf(report, "%s %s → %s\n  来源 %s\n  SHA-256 %s\n  权限新增 %v，移除 %v\n  服务端入口 %q，生命周期 %v\n", id, from, e.Manifest.Version, e.URL, e.Digest, diff(e.Manifest.Permissions, old.Manifest.Permissions), diff(old.Manifest.Permissions, e.Manifest.Permissions), e.Manifest.Server, e.Manifest.Lifecycle)
		delete(previous, id)
	}
	if len(previous) != 0 {
		var missing []string
		for id := range previous {
			missing = append(missing, id)
		}
		slices.Sort(missing)
		return fmt.Errorf("候选清单遗漏基线插件 %v，下架需人工复核", missing)
	}
	raw, err := json.Marshal(entries)
	if err != nil {
		return err
	}
	raw = append(raw, '\n')
	if len(raw) > maxCatalog {
		return errors.New("生成的目录超过 1 MiB")
	}
	if *out != "" {
		f, err := os.OpenFile(*out, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0644)
		if err != nil {
			return err
		}
		_, writeErr := f.Write(raw)
		if err = errors.Join(writeErr, f.Close()); err != nil {
			_ = os.Remove(*out)
			return err
		}
	}
	fmt.Fprintf(report, "%d 项离线检查通过。仍需人工审核作者、来源、代码、权限用途和许可证。未上传或发布。\n", len(entries))
	return nil
}

func read(f *os.File, limit int64) ([]byte, error) {
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() > limit {
		return nil, errors.New("不是普通文件或超过大小上限")
	}
	raw, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(raw)) > limit {
		return nil, errors.New("文件超过大小上限")
	}
	return raw, nil
}

func load[T any](path string) ([]T, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	raw, err := read(f, maxCatalog)
	if err != nil {
		return nil, err
	}
	var values []T
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if err = d.Decode(&values); err != nil {
		return nil, err
	}
	if d.Decode(new(any)) != io.EOF || len(values) < 1 || len(values) > 100 {
		return nil, errors.New("需要单个含 1 至 100 项的 JSON 数组")
	}
	return values, nil
}

func review(root *os.Root, c candidate) (entry, error) {
	if !plugin.SafePath(c.Archive) || !strings.HasSuffix(c.Archive, ".zip") {
		return entry{}, errors.New("归档必须为目录内的相对 ZIP 路径")
	}
	f, err := root.Open(c.Archive)
	if err != nil {
		return entry{}, err
	}
	raw, err := read(f, plugin.MaxArchive)
	if err != nil {
		return entry{}, err
	}
	p, err := plugin.ReadPackage(raw)
	if err != nil {
		return entry{}, err
	}
	if c.Digest != p.Digest {
		return entry{}, fmt.Errorf("ZIP 摘要不符，实际 SHA-256 %s", p.Digest)
	}
	if c.ID != p.Manifest.ID || c.Version != p.Manifest.Version {
		return entry{}, errors.New("候选身份或版本与包内清单不符")
	}
	if err := p.ValidatePageAssets(); err != nil {
		return entry{}, err
	}
	return entry{p.Manifest, c.URL, p.Digest, "community"}, nil
}

func repository(e entry) string {
	parts := release.FindStringSubmatch(e.URL)
	if parts == nil || parts[2] != e.Manifest.Version || !plugin.SafePath(strings.TrimPrefix(e.URL, "https://github.com/")) {
		return ""
	}
	return parts[1]
}

func validate(entries []entry) error {
	ids, urls, digests := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for i, e := range entries {
		id := e.Manifest.ID
		raw, err := json.Marshal(e.Manifest)
		if err != nil || len(raw) > 128<<10 {
			return fmt.Errorf("第 %d 项清单无法编码或超过 128 KiB", i+1)
		}
		if err := e.Manifest.Validate(); err != nil {
			return fmt.Errorf("第 %d 项清单无效：%w", i+1, err)
		}
		if strings.HasPrefix(id, "markvault.") || (e.Origin != "" && e.Origin != "community") {
			return fmt.Errorf("%s 不是社区来源", id)
		}
		if !sha256Text.MatchString(e.Digest) || repository(e) == "" {
			return fmt.Errorf("%s 需要小写 SHA-256 和匹配版本的固定 GitHub Release ZIP", id)
		}
		if ids[id] || urls[e.URL] || digests[e.Digest] {
			return fmt.Errorf("%s 的插件 ID、来源地址或摘要重复", id)
		}
		ids[id], urls[e.URL], digests[e.Digest] = true, true, true
	}
	return nil
}

// 清单只接受无前导零的三段数字。先比长度，再比字典序，不依赖机器整数范围。
func compare(a, b string) int {
	x, y := strings.Split(a, "."), strings.Split(b, ".")
	for i := range x {
		if len(x[i]) < len(y[i]) {
			return -1
		}
		if len(x[i]) > len(y[i]) {
			return 1
		}
		if n := strings.Compare(x[i], y[i]); n != 0 {
			return n
		}
	}
	return 0
}

func diff(a, b []string) []string {
	var result []string
	for _, p := range a {
		if !slices.Contains(b, p) {
			result = append(result, p)
		}
	}
	slices.Sort(result)
	return result
}
