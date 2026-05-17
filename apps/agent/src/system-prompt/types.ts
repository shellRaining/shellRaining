export interface SystemPromptContext {
  environmentName: string;
  workspaceDir: string;
  telegram: {
    inboxDir: string;
    outputStyle: "chat";
  };
  extraSections?: string[];
}
