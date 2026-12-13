package server

import (
	"context"
	"fmt"
	"math"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"markvault/internal/plugin"
)

type agentTool = plugin.Tool

func (s *Server) findTool(name string) (agentTool, bool) {
	for _, definition := range s.bundle.Tools() {
		if definition.Name == name {
			return definition, true
		}
	}
	return agentTool{}, false
}
func validateSchema(value any, schema object, path string) error {
	if choices, ok := schema["enum"].([]any); ok {
		found := false
		for _, choice := range choices {
			if fmt.Sprint(choice) == fmt.Sprint(value) {
				found = true
			}
		}
		if !found {
			return problem(400, path+" 不在允许范围内")
		}
	}
	if constant, ok := schema["const"]; ok && constant != value {
		return problem(400, path+" 必须明确确认")
	}
	kind := str(schema["type"])
	if kinds, ok := schema["type"].([]any); ok {
		kind = str(kinds[0])
		if value == nil {
			for _, k := range kinds {
				if k == "null" {
					return nil
				}
			}
		}
	}
	switch kind {
	case "object":
		obj, ok := value.(map[string]any)
		if !ok || obj == nil {
			return problem(400, path+" 必须为对象")
		}
		properties, _ := schema["properties"].(map[string]any)
		required, _ := schema["required"].([]any)
		for _, k := range required {
			if _, ok := obj[str(k)]; !ok {
				return problem(400, path+" 缺少字段 "+str(k))
			}
		}
		for k, v := range obj {
			definition, ok := properties[k]
			if !ok {
				if schema["additionalProperties"] == false {
					return problem(400, path+" 包含未知字段 "+k)
				}
				continue
			}
			sub, ok := definition.(map[string]any)
			if !ok {
				return problem(400, path+" Schema 无效")
			}
			if err := validateSchema(v, sub, path+"."+k); err != nil {
				return err
			}
		}
	case "string":
		text, ok := value.(string)
		if !ok {
			return problem(400, path+" 必须为字符串")
		}
		n := utf8.RuneCountInString(text)
		if minimum, ok := schema["minLength"].(float64); ok && n < int(minimum) {
			return problem(400, path+" 不能为空")
		}
		if maximum, ok := schema["maxLength"].(float64); ok && n > int(maximum) {
			return problem(400, path+" 过长")
		}
	case "boolean":
		if _, ok := value.(bool); !ok {
			return problem(400, path+" 必须为布尔值")
		}
	case "integer", "number":
		n, ok := value.(float64)
		if !ok || math.IsNaN(n) || math.IsInf(n, 0) || (kind == "integer" && math.Trunc(n) != n) {
			return problem(400, path+" 必须为有效数字")
		}
		if min, ok := schema["minimum"].(float64); ok && n < min {
			return problem(400, path+" 小于允许值")
		}
		if max, ok := schema["maximum"].(float64); ok && n > max {
			return problem(400, path+" 超过允许值")
		}
	case "array":
		values, ok := value.([]any)
		if !ok {
			return problem(400, path+" 必须为数组")
		}
		if max, ok := schema["maxItems"].(float64); ok && len(values) > int(max) {
			return problem(400, path+" 项目过多")
		}
		if sub, ok := schema["items"].(map[string]any); ok {
			for _, v := range values {
				if err := validateSchema(v, sub, path+"[]"); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

func (s *Server) executeTool(r *http.Request, name string, args object, confirmed bool) (object, error) {
	started := time.Now()
	succeeded := false
	defer func() {
		source := "chat"
		if r.URL.Path == "/api/mcp" {
			source = "mcp"
		}
		operation := s.toolUsageOperation(name)
		if strings.HasPrefix(name, "plugin_") && len(name) == 39 {
			operation = name
		}
		s.recordAgentUsage(r, source, "tool", operation, started, succeeded)
	}()
	// 标记为 Agent 发起，站内助手写入的备注据此与本人手写的区分开。
	result, err := s.runAgentTool(r.WithContext(context.WithValue(r.Context(), agentCallKey{}, true)), name, args, confirmed)
	succeeded = err == nil
	return result, err
}

func (s *Server) runAgentTool(r *http.Request, name string, args object, confirmed bool) (object, error) {
	if strings.HasPrefix(name, "plugin_") {
		return s.executePluginTool(r, name, args, confirmed)
	}
	if err := s.requirePlugin(r, "markvault.tools"); err != nil {
		return nil, err
	}
	definition, ok := s.findTool(name)
	if !ok {
		return nil, problem(400, "未知工具")
	}
	if err := permit(r, definition.Permission); err != nil {
		return nil, err
	}
	if definition.Write && !confirmed {
		return nil, problem(409, "写操作需要用户确认")
	}
	if err := validateSchema(args, definition.Schema, "arguments"); err != nil {
		return nil, err
	}
	return s.bundle.RunTool(s.business(r), name, args)
}

func (s *Server) agentCapabilities(w http.ResponseWriter, r *http.Request) error {
	return success(w, s.bundle.Capabilities(shareOrigin(r)))
}
func (s *Server) mcp(w http.ResponseWriter, r *http.Request) error {
	if err := s.requirePlugin(r, "markvault.mcp-server"); err != nil {
		return err
	}
	if who(r).APIKeyID == "" {
		return problem(401, "MCP 需要 API Key")
	}
	if origin := r.Header.Get("Origin"); origin != "" {
		allowed := origin == shareOrigin(r)
		for _, value := range s.config.AllowedOrigins {
			if value == origin {
				allowed = true
			}
		}
		if !allowed {
			return problem(403, "不允许该跨域来源")
		}
	}
	// 身份、来源和请求大小由宿主检查，协议适配器只接收限长输入和协商格式。
	return s.bundle.MCP(w, http.MaxBytesReader(w, r.Body, 2<<20), r.Header.Get("Accept"), plugin.MCPHost{
		Tools:   func() ([]agentTool, error) { return s.availableTools(r) },
		Allowed: func(d agentTool) bool { return s.externalToolAllowed(r, d) },
		Execute: func(name string, args object, confirmed bool) (object, error) {
			return s.executeTool(r, name, args, confirmed)
		},
		InvalidCall: func(name string) { s.recordAgentUsage(r, "mcp", "tool", s.toolUsageOperation(name), time.Now(), false) },
		ErrorMessage: func(err error) string {
			if e, ok := err.(*httpError); ok {
				return e.message
			}
			s.log.Error("工具执行失败", "error", err)
			return "工具执行失败"
		},
	})
}
