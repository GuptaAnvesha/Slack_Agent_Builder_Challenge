#!/usr/bin/env node
/**
 * Bridge Accessibility MCP Server
 *
 * Exposes Bridge's accessibility engine over the Model Context Protocol so it
 * can be used by ANY MCP client — the Bridge Slack agent consumes it, and the
 * same server plugs into Claude Desktop, IDEs, or other agents unchanged.
 *
 * Run standalone:  node src/mcp-server.js   (stdio transport)
 */
import "dotenv/config";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { simplify, translate, altText } from "./gemini.js";

const server = new Server(
  { name: "bridge-accessibility", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

const TOOLS = [
  {
    name: "simplify_text",
    description:
      "Rewrite text in plain, accessible language for dyslexic, neurodivergent, or non-native-English readers. Short sentences, no jargon or idioms, preserves every fact and action item.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "The text to simplify." },
      },
      required: ["text"],
    },
  },
  {
    name: "translate_text",
    description:
      "Translate text into a target language, preserving tone, @mentions, emoji, links, and formatting.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "The text to translate." },
        language: { type: "string", description: "Target language, e.g. Hindi, Spanish." },
      },
      required: ["text", "language"],
    },
  },
  {
    name: "describe_image",
    description:
      "Write a faithful alt-text description of an image for blind and low-vision users. Transcribes any text, tables, chart values, or error messages in the image.",
    inputSchema: {
      type: "object",
      properties: {
        image_base64: { type: "string", description: "Base64-encoded image data." },
        media_type: {
          type: "string",
          description: "MIME type: image/png, image/jpeg, image/gif, or image/webp.",
        },
        context: {
          type: "string",
          description: "Optional: the message the image was shared with.",
        },
      },
      required: ["image_base64", "media_type"],
    },
  },
];

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args } = req.params;
  try {
    let result;
    switch (name) {
      case "simplify_text":
        result = await simplify(args.text);
        break;
      case "translate_text":
        result = await translate(args.text, args.language);
        break;
      case "describe_image":
        result = await altText(args.image_base64, args.media_type, args.context || "");
        break;
      default:
        return {
          content: [{ type: "text", text: `Unknown tool: ${name}` }],
          isError: true,
        };
    }
    return { content: [{ type: "text", text: result }] };
  } catch (err) {
    return {
      content: [{ type: "text", text: `Tool error: ${err.message}` }],
      isError: true,
    };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("Bridge Accessibility MCP server running (stdio)");
