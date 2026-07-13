import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { simplify, translate, MODEL } from "./gemini.js";
import { getLanguage, setLanguage } from "./prefs.js";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const MAX_TURNS = 8;

// ---------------------------------------------------------------------------
// MCP integration — Bridge's accessibility engine runs as an MCP server
// (src/mcp-server.js); this agent consumes it as an MCP client. The same
// server also works in Claude Desktop or any other MCP client, unchanged.
// ---------------------------------------------------------------------------

let mcpClient = null;
let mcpTools = []; // tool defs discovered from the MCP server (JSON-schema style)
const mcpToolNames = new Set();

export async function initMcp() {
  try {
    const serverPath = path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      "mcp-server.js"
    );
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [serverPath],
      env: { ...process.env },
    });
    const client = new Client({ name: "bridge-slack-agent", version: "1.0.0" });
    await client.connect(transport);
    const { tools } = await client.listTools();
    mcpClient = client;
    mcpTools = tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema,
    }));
    for (const t of tools) mcpToolNames.add(t.name);
    console.log(
      `🔌 MCP connected: bridge-accessibility server exposing [${tools.map((t) => t.name).join(", ")}]`
    );
  } catch (err) {
    console.warn(
      `⚠️ MCP server unavailable (${err.message}) — falling back to in-process accessibility tools.`
    );
  }
}

// ---------------------------------------------------------------------------
// Tool definitions (JSON-schema style; converted to Gemini format below)
// ---------------------------------------------------------------------------

const NATIVE_TOOLS = [
  {
    name: "search_messages",
    description:
      "Search the Slack workspace for messages relevant to a query. Use this to find where something was discussed or decided. Returns matching messages with their channel, author, and permalink.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "What to search for, in plain keywords." },
      },
      required: ["query"],
    },
  },
  {
    name: "read_channel_history",
    description:
      "Read the most recent messages in a specific channel. Use this to catch up on or summarize a channel. Provide the channel ID (looks like C0123ABC).",
    input_schema: {
      type: "object",
      properties: {
        channel_id: { type: "string", description: "The Slack channel ID, e.g. C0123ABC." },
        limit: { type: "number", description: "How many recent messages to read (default 40, max 100)." },
      },
      required: ["channel_id"],
    },
  },
  {
    name: "get_user_preference",
    description:
      "Get the current user's saved preferred language, if they have set one. Returns null if unset.",
    input_schema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "set_user_preference",
    description: "Save the current user's preferred language for translations.",
    input_schema: {
      type: "object",
      properties: {
        language: { type: "string", description: "The language to save, e.g. Hindi." },
      },
      required: ["language"],
    },
  },
];

// Used only if the MCP server failed to start, so the agent still works.
const FALLBACK_TOOLS = [
  {
    name: "simplify_text",
    description:
      "Rewrite text in plain, accessible language for dyslexic, neurodivergent, or non-native-English readers. Short sentences, no jargon, preserves all facts.",
    input_schema: {
      type: "object",
      properties: { text: { type: "string", description: "The text to simplify." } },
      required: ["text"],
    },
  },
  {
    name: "translate_text",
    description:
      "Translate text into a target language, preserving tone, mentions, and formatting.",
    input_schema: {
      type: "object",
      properties: {
        text: { type: "string", description: "The text to translate." },
        language: { type: "string", description: "The target language, e.g. Hindi, Spanish." },
      },
      required: ["text", "language"],
    },
  },
];

// --- JSON Schema -> Gemini Schema (uppercase Type enum, whitelisted keys) ----

const KEEP_KEYS = new Set(["type", "description", "properties", "required", "items", "enum", "format", "nullable"]);

function toGeminiSchema(schema) {
  if (!schema || typeof schema !== "object") return schema;
  const out = {};
  for (const [k, v] of Object.entries(schema)) {
    if (!KEEP_KEYS.has(k)) continue;
    if (k === "type" && typeof v === "string") {
      out.type = v.toUpperCase();
    } else if (k === "properties" && v) {
      out.properties = Object.fromEntries(
        Object.entries(v).map(([pk, pv]) => [pk, toGeminiSchema(pv)])
      );
    } else if (k === "items") {
      out.items = toGeminiSchema(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function toFunctionDeclarations(tools) {
  return tools.map((t) => {
    const decl = { name: t.name, description: t.description };
    const s = t.input_schema;
    if (s?.properties && Object.keys(s.properties).length > 0) {
      decl.parameters = toGeminiSchema(s);
    }
    return decl;
  });
}

function activeTools() {
  return mcpClient ? [...NATIVE_TOOLS, ...mcpTools] : [...NATIVE_TOOLS, ...FALLBACK_TOOLS];
}

// ---------------------------------------------------------------------------
// Tool implementations. `ctx` carries the Slack client + the requesting user.
// ---------------------------------------------------------------------------

const userNameCache = new Map();
async function displayName(client, userId) {
  if (!userId) return "someone";
  if (userNameCache.has(userId)) return userNameCache.get(userId);
  try {
    const { user } = await client.users.info({ user: userId });
    const name = user.profile?.display_name || user.real_name || user.name;
    userNameCache.set(userId, name);
    return name;
  } catch {
    return "someone";
  }
}

async function runTool(name, input, ctx) {
  const { client, userId } = ctx;

  // Accessibility tools are served over MCP when the server is connected.
  if (mcpClient && mcpToolNames.has(name)) {
    const res = await mcpClient.callTool({ name, arguments: input });
    const text = (res.content ?? [])
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("\n");
    return res.isError ? { error: text } : { result: text };
  }

  switch (name) {
    case "search_messages": {
      // Prefer the Real-Time Search API; fall back to classic search.
      try {
        const res = await client.apiCall("assistant.search.context", {
          query: input.query,
          limit: 8,
        });
        const msgs = res?.results?.messages ?? [];
        if (msgs.length) {
          return msgs.map((m) => ({
            channel: m.channel?.name || m.channel_id,
            author: m.author_user_id ? `<@${m.author_user_id}>` : "someone",
            text: m.content || m.text,
            permalink: m.permalink,
          }));
        }
      } catch {
        /* fall through */
      }
      try {
        const res = await client.search.messages({ query: input.query, count: 8 });
        return (res.messages?.matches ?? []).map((m) => ({
          channel: m.channel?.name,
          author: m.username,
          text: m.text,
          permalink: m.permalink,
        }));
      } catch (e) {
        return { error: `Search unavailable: ${e.data?.error || e.message}` };
      }
    }

    case "read_channel_history": {
      const limit = Math.min(input.limit || 40, 100);
      try {
        const { messages } = await client.conversations.history({
          channel: input.channel_id,
          limit,
        });
        const usable = messages
          .filter((m) => m.type === "message" && m.text && !m.subtype)
          .reverse();
        return Promise.all(
          usable.map(async (m) => ({
            author: await displayName(client, m.user),
            text: m.text,
          }))
        );
      } catch (e) {
        return {
          error: `Can't read that channel (${e.data?.error || e.message}). The bot may need to be invited with /invite @Bridge.`,
        };
      }
    }

    case "simplify_text":
      return { simplified: await simplify(input.text) };

    case "translate_text":
      return { translated: await translate(input.text, input.language) };

    case "get_user_preference":
      return { language: getLanguage(userId) };

    case "set_user_preference":
      setLanguage(userId, input.language);
      return { ok: true, language: input.language };

    default:
      return { error: `Unknown tool: ${name}` };
  }
}

// ---------------------------------------------------------------------------
// The agent loop (Gemini function calling)
// ---------------------------------------------------------------------------

const SYSTEM = `You are Bridge, an accessibility agent inside Slack. Your job is to make workplace communication accessible for people who are blind, deaf, dyslexic, neurodivergent, or working in a second language.

You have tools to search the workspace, read channels, simplify text, translate text, and remember a user's preferred language. Use them proactively and chain them when a request needs several steps. For example, "find our launch decision and explain it simply in Hindi" should: search_messages -> (optionally read_channel_history) -> simplify_text -> translate_text.

Always respond in plain, accessible language: short sentences, common words, no idioms. Format replies in Slack mrkdwn (*bold*, _italics_, • bullets, <#C123> channel links). When you use searched messages, cite them with their permalink. If a tool returns an error telling you the bot must be invited to a channel, relay that to the user clearly.`;

const STATUS_LABELS = {
  search_messages: "is searching the workspace...",
  read_channel_history: "is reading the conversation...",
  simplify_text: "is putting it in plain language...",
  translate_text: "is translating...",
};

/**
 * Run the agentic loop for one user request.
 * @param {string} userText - the user's message
 * @param {object} ctx - { client, userId, onStatus?: (s)=>Promise }
 * @returns {Promise<string>} final assistant text
 */
export async function runAgent(userText, ctx) {
  const contents = [{ role: "user", parts: [{ text: userText }] }];

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const res = await ai.models.generateContent({
      model: MODEL,
      contents,
      config: {
        systemInstruction: SYSTEM,
        maxOutputTokens: 1600,
        tools: [{ functionDeclarations: toFunctionDeclarations(activeTools()) }],
      },
    });

    const calls = res.functionCalls;
    if (!calls || calls.length === 0) {
      return (res.text || "").trim() || "Sorry — I couldn't produce a reply. Please try again.";
    }

    // Record the model's tool-call turn.
    const modelContent = res.candidates?.[0]?.content;
    if (modelContent) contents.push(modelContent);

    if (ctx.onStatus) {
      await ctx.onStatus(STATUS_LABELS[calls[0]?.name] || "is working on it...");
    }

    const responseParts = await Promise.all(
      calls.map(async (call) => {
        const result = await runTool(call.name, call.args || {}, ctx);
        return {
          functionResponse: {
            name: call.name,
            response: { result },
          },
        };
      })
    );
    contents.push({ role: "user", parts: responseParts });
  }

  return "This is taking more steps than expected — could you narrow the request a little?";
}
