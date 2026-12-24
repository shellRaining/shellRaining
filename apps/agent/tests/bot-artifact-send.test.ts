import { mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { beforeEach, describe, expect, it, vi } from "vitest";

const runtimePrompt = vi.fn(async () => ({
  artifactsOutput: "",
  text: "",
}));
const isRunning = vi.fn(() => false);
const startTyping = vi.fn(async () => undefined);
const post = vi.fn(async () => undefined);
const subscribe = vi.fn(async () => undefined);
const detectFiles = vi.fn(
  async () => [] as Array<{ filename: string; path: string; type: "document" }>,
);
const snapshotWorkspace = vi.fn(async () => new Map<string, number>());
const normalizeTelegramInput = vi.fn(async () => ({
  images: [],
  isProcessable: true,
  savedFiles: [],
  text: "生成文件",
  warnings: [],
}));

let onDirectMessageHandler:
  | ((
      thread: {
        id: string;
        post: typeof post;
        startTyping: typeof startTyping;
        subscribe: typeof subscribe;
      },
      message: any,
    ) => Promise<void>)
  | undefined;

vi.mock("@chat-adapter/telegram", () => ({
  createTelegramAdapter: vi.fn(() => ({ postMessage: vi.fn() })),
}));

vi.mock("@chat-adapter/state-memory", () => ({
  createMemoryState: vi.fn(() => ({})),
}));

vi.mock("chat", () => ({
  Chat: class Chat {
    public readonly webhooks = {
      telegram: vi.fn(async () => new Response(null, { status: 200 })),
    };

    onDirectMessage(handler: typeof onDirectMessageHandler): void {
      onDirectMessageHandler = handler;
    }

    onNewMention(): void {}
    onSubscribedMessage(): void {}
  },
}));

vi.mock("../src/runtime/telegram-input.js", () => ({
  isTelegramInputMessage: vi.fn(() => true),
  normalizeTelegramInput,
}));

vi.mock("../src/runtime/artifact-detector.js", () => ({
  detectFiles,
  snapshotWorkspace,
}));

vi.mock("../src/runtime/workspace.js", () => ({
  configureWorkspaceState: vi.fn(),
  formatPath: vi.fn((value: string) => value),
  getWorkspace: vi.fn(async () => "/mock/workspace"),
  setWorkspace: vi.fn(async () => "/mock/workspace"),
}));

function createConfig() {
  return {
    agents: {
      default: {
        aliases: [],
        displayName: "shellRaining",
        id: "default",
        personaRoot: "/mock/base/agents/default",
        piProfile: "default",
        profileRoot: "/mock/agent",
      },
    },
    cron: {
      jobsPath: "/mock/base/cron/jobs.json",
      misfireGraceMs: 5 * 60 * 1000,
      runTimeoutMs: 5 * 60 * 1000,
    },
    logging: {
      file: {
        enabled: true,
        frequency: "daily" as const,
        limit: {
          count: 10,
        },
        mkdir: true,
        path: "/mock/base/logs/shellraining.log",
      },
      level: "info" as const,
    },
    paths: {
      baseDir: "/mock/base",
      workspace: "/mock/workspace",
    },
    runtime: {},
    server: {
      port: 1234,
    },
    stt: {},
    telegram: {
      allowedUsers: [1],
      apiBaseUrl: "https://telegram.example",
      botToken: "token",
      defaultAgent: "default",
      showThinking: false,
    },
  };
}

function createRuntime() {
  return {
    isRunning,
    listSessions: vi.fn(async () => []),
    newSession: vi.fn(async () => undefined),
    prompt: runtimePrompt,
    steer: vi.fn(async () => undefined),
    switchSession: vi.fn(async () => true),
  };
}

async function createArtifact(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "shellraining-artifact-"));
  const filePath = join(dir, "report.txt");
  await writeFile(filePath, "hello");
  detectFiles.mockResolvedValue([{ filename: "report.txt", path: filePath, type: "document" }]);
  return filePath;
}

describe("bot artifact sending", () => {
  beforeEach(() => {
    onDirectMessageHandler = undefined;
    runtimePrompt.mockClear();
    runtimePrompt.mockResolvedValue({ artifactsOutput: "", text: "" });
    isRunning.mockReset();
    isRunning.mockReturnValue(false);
    startTyping.mockClear();
    post.mockClear();
    subscribe.mockClear();
    detectFiles.mockReset();
    detectFiles.mockResolvedValue([]);
    snapshotWorkspace.mockClear();
    normalizeTelegramInput.mockClear();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }))),
    );
  });

  it("sends detected artifacts directly through Telegram sendDocument", async () => {
    await createArtifact();

    const { createBot } = await import("../src/bot.js");
    const bot = createBot(createConfig(), createRuntime() as never);
    void bot;

    await onDirectMessageHandler?.(
      { id: "telegram:123:456", post, startTyping, subscribe },
      { author: { userId: 1 }, id: "m1", text: "生成文件" },
    );

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = vi.mocked(fetch).mock.calls[0] ?? [];
    expect(url).toBe("https://telegram.example/bottoken/sendDocument");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBeInstanceOf(FormData);
    expect(post).not.toHaveBeenCalledWith(expect.stringContaining("生成文件："));
  });

  it("posts a path fallback only when direct Telegram upload fails", async () => {
    const filePath = await createArtifact();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ description: "file too large", ok: false }), {
            status: 400,
          }),
      ),
    );

    const { createBot } = await import("../src/bot.js");
    const bot = createBot(createConfig(), createRuntime() as never);
    void bot;

    await onDirectMessageHandler?.(
      { id: "telegram:123", post, startTyping, subscribe },
      { author: { userId: 1 }, id: "m2", text: "生成文件" },
    );

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(`生成文件：report.txt\n${filePath}`);
  });
});
