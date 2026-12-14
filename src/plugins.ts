import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import type { ToolRegistry } from "./tools/registry.js";

/**
 * Aether plugins (like Claude Code / agy CLI extensions, original format).
 * Drop a .mjs file in ~/.aether/plugins/ exporting:
 *   export default { name: "my-plugin", tools: [{ def, execute }] }
 * or named export `tools`. Tools join the agent loop immediately.
 * Only load plugins you trust: they run with your permissions.
 */
export function pluginsDir(): string {
  return path.join(os.homedir(), ".aether", "plugins");
}

export function listPluginFiles(): string[] {
  try {
    return fs.readdirSync(pluginsDir()).filter((f) => f.endsWith(".mjs") || f.endsWith(".js"));
  } catch {
    return [];
  }
}

export async function loadPlugins(registry: ToolRegistry): Promise<string[]> {
  const loaded: string[] = [];
  for (const file of listPluginFiles()) {
    try {
      const mod = await import(pathToFileURL(path.join(pluginsDir(), file)).href);
      const plugin = mod.default ?? mod;
      const tools = plugin.tools ?? mod.tools ?? [];
      for (const tool of tools) {
        if (tool?.def?.name && typeof tool.execute === "function") {
          registry.register(tool.def, tool.execute);
        }
      }
      loaded.push(plugin.name ?? file);
    } catch (err) {
      loaded.push(`${file} (failed: ${(err as Error).message})`);
    }
  }
  return loaded;
}

export const EXAMPLE_PLUGIN = `// ~/.aether/plugins/hello.mjs
export default {
  name: "hello",
  tools: [{
    def: {
      name: "HelloPlugin",
      description: "Example plugin tool: greet by name",
      parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
    },
    execute: async ({ name }) => \`Hello, \${name}! From an Aether plugin.\`,
  }],
};
`;
