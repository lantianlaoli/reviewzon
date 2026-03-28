import { OpenRouter } from "@openrouter/sdk";
import type { ChatResponse } from "@openrouter/sdk/models/chatresponse";

export type PromptMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

type SendPromptOptions = {
  model?: string;
  temperature?: number;
  maxTokens?: number;
};

type SendPromptResult = {
  message: string;
  model: string;
};

const DEFAULT_MODEL = "google/gemini-2.5-flash";
const FALLBACK_MODELS = ["qwen/qwen-2.5-72b-instruct"];
const APP_TITLE = "Reviewzon";

let client: OpenRouter | null = null;

function getApiKey(): string {
  const apiKey = process.env.OPENROUTER_API_KEY;

  if (!apiKey) {
    throw new Error("OPENROUTER_API_KEY is not configured.");
  }

  return apiKey;
}

function getClient(): OpenRouter {
  if (client) {
    return client;
  }

  client = new OpenRouter({
    apiKey: getApiKey(),
  });

  return client;
}

function extractTextContent(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  if (Array.isArray(value)) {
    return value
      .map((item) => extractTextContent(item))
      .filter(Boolean)
      .join("\n")
      .trim();
  }

  if (!value || typeof value !== "object") {
    return "";
  }

  const record = value as Record<string, unknown>;

  if (typeof record.text === "string") {
    return record.text;
  }

  if (typeof record.content === "string") {
    return record.content;
  }

  if (record.type === "text" && typeof record.text === "string") {
    return record.text;
  }

  return "";
}

function normalizeResponse(response: ChatResponse): SendPromptResult {
  const firstChoice = response.choices[0];
  const message = extractTextContent(firstChoice?.message?.content).trim();

  if (!message) {
    throw new Error("OpenRouter returned an empty response.");
  }

  return {
    message,
    model: response.model,
  };
}

export async function sendPromptText(
  messages: PromptMessage[],
  options: SendPromptOptions = {},
): Promise<SendPromptResult> {
  const preferredModel = options.model || process.env.OPENROUTER_MODEL || DEFAULT_MODEL;
  const models = [
    preferredModel,
    ...FALLBACK_MODELS.filter((model) => model !== preferredModel),
  ];
  let lastError: unknown;

  for (const model of models) {
    try {
      const response = await getClient().chat.send({
        appTitle: APP_TITLE,
        chatGenerationParams: {
          model,
          messages,
          temperature: options.temperature,
          maxTokens: options.maxTokens,
          stream: false,
        },
      });

      return normalizeResponse(response);
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("OpenRouter request failed.");
}
