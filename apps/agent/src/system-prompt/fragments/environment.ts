import type { SystemPromptContext } from "../types.js";

export function buildEnvironmentPrompt(context: SystemPromptContext): string {
  return [
    `You are running inside ${context.environmentName}'s personal environment.`,
    `Your default working directory is ${context.workspaceDir}. Treat this as the root of your available workspace.`,
    "Do not assume host-specific home paths such as /Users/shellraining or /host/home exist.",
    "Keep file searches scoped to the current task and the configured workspace; avoid broad filesystem scans.",
  ].join("\n");
}
