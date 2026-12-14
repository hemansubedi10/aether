import type { ChatChunk, HealthStatus, Message, ProviderConfig, ToolDef } from "../types.js";
import type { Provider } from "./index.js";

/**
 * Offline mock provider (AETHER_MOCK=1).
 * Lets anyone verify install, TUI, agent loop and tools with no model,
 * no API key and no network. It echoes the last user message and,
 * when tools are offered and the prompt asks to read a file, emits one
 * ReadFile tool call so the full agentic loop can be tested end to end.
 */
export class MockProvider implements Provider {
  readonly name: string;
  readonly config: ProviderConfig;
  constructor(config: ProviderConfig) {
    this.name = config.name;
    this.config = config;
  }
  async listModels(): Promise<string[]> {
    return this.config.models.length ? this.config.models : ["aether-mock-1"];
  }
  async health(): Promise<Omit<HealthStatus, "provider">> {
    return { healthy: true, failures: 0, lastCheck: Date.now(), circuitOpen: false, cooldownUntil: 0 };
  }
  async *chat(messages: Message[], tools: ToolDef[]): AsyncIterable<ChatChunk> {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    const text = typeof lastUser?.content === "string" ? lastUser.content : "";
    const toolResult = [...messages].reverse().find((m) => m.role === "tool");
    const readTool = tools?.find((t) => t.name === "ReadFile");
    const wantsRead = /read\s+(\S+)/i.exec(text);
    if (!toolResult && readTool && wantsRead) {
      yield {
        type: "tool_call",
        tool_call: {
          id: "call_mock_1",
          type: "function",
          function: { name: "ReadFile", arguments: JSON.stringify({ path: wantsRead[1] }) },
        },
      };
      yield { type: "done", usage: { input_tokens: 10, output_tokens: 5 } };
      return;
    }
    const reply = toolResult
      ? `[aether-mock] Tool result received (${String(toolResult.content).length} chars). Loop works.`
      : `[aether-mock] Echo: ${text || "hello"} — Aether core is working. Connect Ollama or an API key for a real model.`;
    for (const word of reply.split(" ")) {
      yield { type: "text", text: word + " " };
    }
    yield { type: "done", usage: { input_tokens: 10, output_tokens: reply.split(" ").length } };
  }
}
