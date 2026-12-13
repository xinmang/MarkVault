package plugins

import (
	"embed"
	"markvault/internal/plugin"
)

// 线上目录只补充离线样例。只有从固定项目地址手动刷新，且资产来自同一个仓库时才标记为官方。
var officialCatalog = plugin.CatalogSource{
	URL:           "https://raw.githubusercontent.com/xinmang/MarkVault/main/plugins/official-catalog.json",
	ReleasePrefix: "https://github.com/xinmang/MarkVault/releases/download/",
}

//go:embed packages/*.zip
var packages embed.FS

func Samples() map[string]*plugin.Package {
	result := map[string]*plugin.Package{}
	entries, _ := packages.ReadDir("packages")
	for _, entry := range entries {
		raw, err := packages.ReadFile("packages/" + entry.Name())
		if err != nil {
			continue
		}
		p, err := plugin.ReadPackage(raw)
		if err == nil {
			result[p.Manifest.ID] = p
		}
	}
	return result
}
