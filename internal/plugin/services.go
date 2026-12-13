package plugin

import (
	"context"
	"io"
	"net/http"
)

type ModelSettings struct {
	Provider          string `json:"provider"`
	URL               string `json:"apiUrl"`
	Model             string `json:"model"`
	Prompt            string `json:"customPrompt"`
	Custom            bool   `json:"enableCustomPrompt"`
	Enabled           bool   `json:"enabled"`
	HasKey            bool   `json:"hasApiKey"`
	HasPluginProvider bool   `json:"hasPluginProvider"`
	Created           any    `json:"createdAt"`
	Updated           any    `json:"updatedAt"`
	Key               string `json:"-"`
}
type ModelCall struct {
	ID        string         `json:"id"`
	Name      string         `json:"name"`
	Arguments map[string]any `json:"arguments"`
}
type Message struct {
	Role    string      `json:"role"`
	Content string      `json:"content"`
	CallID  string      `json:"callId,omitempty"`
	Calls   []ModelCall `json:"calls,omitempty"`
}
type Tool struct {
	PluginID    string         `json:"pluginId,omitempty"`
	Revision    string         `json:"-"`
	Name        string         `json:"name"`
	Title       string         `json:"title"`
	Description string         `json:"description"`
	Schema      map[string]any `json:"inputSchema"`
	Permission  string         `json:"requiredPermission"`
	Write       bool           `json:"write"`
	Destructive bool           `json:"destructive"`
}

// ModelHost 只提供经过宿主策略校验的网络能力。
type ModelHost struct {
	BaseURL func(string) (string, error)
	Client  func() *http.Client
	Error   func(int, string) error
	NewID   func() string
}
type ModelProvider interface {
	Chat(context.Context, ModelHost, ModelSettings, string, []Message, []Tool) (string, []ModelCall, error)
	Models(context.Context, ModelHost, ModelSettings) ([]string, error)
}

// AgentAction 是宿主已验证的待确认操作。来源标识只在宿主内部保存。
type AgentAction struct {
	ModelCall
	Title, Summary                   string
	Destructive                      bool
	Token, ExpiresAt, PluginRevision string
}

type AgentHost struct {
	Tools        func() ([]Tool, error)
	Model        func(string, []Message, []Tool) (string, []ModelCall, error)
	Execute      func(string, map[string]any) (map[string]any, error)
	Validate     func(ModelCall, Tool) error
	Confirm      func([]ModelCall) ([]AgentAction, error)
	ErrorMessage func(error) string
}
type Agent interface {
	Chat(context.Context, AgentHost, ModelSettings, []Message, int) (map[string]any, error)
	Suggestions(any) (string, []ModelCall, error)
	Describe(ModelCall, Tool) (summary string, destructive bool)
	PluginReply(agentID, content string, pending []AgentAction) map[string]any
}
type MCPHost struct {
	Tools        func() ([]Tool, error)
	Allowed      func(Tool) bool
	Execute      func(string, map[string]any, bool) (map[string]any, error)
	InvalidCall  func(string)
	ErrorMessage func(error) string
}

// CatalogSource 只由程序装配，管理员添加的地址不能改变可信来源。
type CatalogSource struct {
	URL           string
	ReleasePrefix string
}

// Bundle 在进程入口装配，核心不引用具体实现包。
type Bundle struct {
	ImageHosting ImageHosting
	Manifests    map[string]Manifest
	Policy       Policy
	// PreferenceOptions 是内置布局额外支持的账号偏好值。
	PreferenceOptions map[string][]string
	Samples           map[string]*Package
	OfficialCatalog   CatalogSource
	Providers         map[string][2]string
	Model             ModelProvider
	Agent             Agent
	Tools             func() []Tool
	RunTool           func(Business, string, map[string]any) (map[string]any, error)
	MCP               func(http.ResponseWriter, io.Reader, string, MCPHost) error
	Capabilities      func(string) map[string]any
	SystemPrompt      string
}
