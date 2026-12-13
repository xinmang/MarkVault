package plugins

import "markvault/internal/plugin"

func Bundle() plugin.Bundle {
	// 只解析一次内置工具清单，返回独立切片，避免追加其他插件的工具污染后续请求。
	tools := Tools()
	return plugin.Bundle{
		Manifests: Builtins(), Policy: Policy(), PreferenceOptions: layoutPreferences(),
		ImageHosting: HTTPImageHosting{}, Samples: Samples(), OfficialCatalog: officialCatalog, Providers: ModelProviders,
		Model: ModelAdapter{}, Agent: Assistant{},
		Tools: func() []plugin.Tool { return append([]plugin.Tool(nil), tools...) }, RunTool: RunTool,
		MCP: MCP, Capabilities: AgentCapabilities, SystemPrompt: AgentSystemPrompt,
	}
}
