import "dotenv/config";
import bolt from "@slack/bolt";
import { simplify, altText, translate } from "./gemini.js";
import { getLanguage, setLanguage } from "./prefs.js";
import { runAgent, initMcp } from "./agent.js";

const { App, Assistant, LogLevel } = bolt;

const app = new App({
  token: process.env.SLACK_BOT_TOKEN,
  appToken: process.env.SLACK_APP_TOKEN,
  signingSecret: process.env.SLACK_SIGNING_SECRET,
  socketMode: true,
  logLevel: LogLevel.INFO,
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Post ephemerally in the channel; fall back to a DM if the bot isn't a member. */
async function replyPrivately(client, { channel, user, text }) {
  try {
    await client.chat.postEphemeral({ channel, user, text });
  } catch {
    const { channel: dm } = await client.conversations.open({ users: user });
    await client.chat.postMessage({ channel: dm.id, text });
  }
}

// ---------------------------------------------------------------------------
// Feature 1 — AI assistant thread (Slack AI capabilities + Real-Time Search)
// ---------------------------------------------------------------------------

const assistant = new Assistant({
  threadStarted: async ({ say, setSuggestedPrompts }) => {
    await say(
      "Hi, I'm *Bridge* 👋 — I make Slack accessible for everyone.\n\n" +
        "• Ask me to *catch you up* on any channel in plain language\n" +
        "• *Set your language* (e.g. \"set my language to Hindi\") and use the *Translate with Bridge* shortcut on any message\n" +
        "• Use the *Simplify with Bridge* shortcut to get any message in plain, easy words\n" +
        "• Invite me to a channel and I'll add *alt-text descriptions* to every image automatically"
    );
    await setSuggestedPrompts({
      prompts: [
        { title: "Catch me up", message: "Catch me up on this channel in plain language" },
        { title: "Set my language", message: "Set my preferred language to Hindi" },
        { title: "What can you do?", message: "What can you do for me?" },
      ],
    });
  },

  threadContextChanged: async ({ saveThreadContext }) => {
    await saveThreadContext();
  },

  userMessage: async ({ client, message, say, setStatus, getThreadContext }) => {
    const text = message.text || "";
    try {
      await setStatus("is thinking...");

      // If the user is viewing a channel, tell the agent so "catch me up here" works.
      let contextNote = "";
      try {
        const context = await getThreadContext();
        if (context?.channel_id) {
          contextNote = `\n\n(The user is currently viewing channel ${context.channel_id}. If they refer to "this channel" or "here", use that channel ID.)`;
        }
      } catch {
        /* no context available */
      }

      const reply = await runAgent(text + contextNote, {
        client,
        userId: message.user,
        onStatus: (s) => setStatus(s),
      });
      await say(reply);
    } catch (err) {
      console.error("assistant error:", err);
      await say("Sorry — something went wrong on my side. Please try that again.");
    }
  },
});

app.assistant(assistant);

// ---------------------------------------------------------------------------
// Feature 2 — "Simplify with Bridge" message shortcut (plain language)
// ---------------------------------------------------------------------------

app.shortcut("simplify_message", async ({ shortcut, ack, client }) => {
  await ack();
  const original = shortcut.message?.text;
  const { id: userId } = shortcut.user;
  const channel = shortcut.channel.id;

  if (!original) {
    await replyPrivately(client, {
      channel,
      user: userId,
      text: "That message has no text I can simplify.",
    });
    return;
  }

  try {
    const simple = await simplify(original);
    await replyPrivately(client, {
      channel,
      user: userId,
      text: `✍️ *Plain-language version (only you can see this):*\n\n${simple}`,
    });
  } catch (err) {
    console.error("simplify error:", err);
    await replyPrivately(client, {
      channel,
      user: userId,
      text: "Sorry — I couldn't simplify that message. Please try again.",
    });
  }
});

// ---------------------------------------------------------------------------
// Feature 3 — "Translate with Bridge" message shortcut
// ---------------------------------------------------------------------------

app.shortcut("translate_message", async ({ shortcut, ack, client }) => {
  await ack();
  const original = shortcut.message?.text;
  const { id: userId } = shortcut.user;
  const channel = shortcut.channel.id;

  const language = getLanguage(userId);
  if (!language) {
    await replyPrivately(client, {
      channel,
      user: userId,
      text: "First tell me your language with */bridge language <your language>* (for example `/bridge language Hindi`), then try again.",
    });
    return;
  }
  if (!original) {
    await replyPrivately(client, {
      channel,
      user: userId,
      text: "That message has no text I can translate.",
    });
    return;
  }

  try {
    const translated = await translate(original, language);
    await replyPrivately(client, {
      channel,
      user: userId,
      text: `🌍 *In ${language} (only you can see this):*\n\n${translated}`,
    });
  } catch (err) {
    console.error("translate error:", err);
    await replyPrivately(client, {
      channel,
      user: userId,
      text: "Sorry — I couldn't translate that message. Please try again.",
    });
  }
});

// ---------------------------------------------------------------------------
// Feature 4 — automatic alt-text for shared images
// ---------------------------------------------------------------------------

const processedFiles = new Set();
const IMAGE_TYPES = {
  "image/png": "image/png",
  "image/jpeg": "image/jpeg",
  "image/gif": "image/gif",
  "image/webp": "image/webp",
};
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

app.event("file_shared", async ({ event, client }) => {
  const fileId = event.file_id;
  if (processedFiles.has(fileId)) return;
  processedFiles.add(fileId);

  try {
    const { file } = await client.files.info({ file: fileId });
    const mediaType = IMAGE_TYPES[file.mimetype];
    if (!mediaType || file.size > MAX_IMAGE_BYTES) return;

    // Find where it was shared so we can reply in that thread.
    const shares = { ...(file.shares?.public || {}), ...(file.shares?.private || {}) };
    const channelId = event.channel_id || Object.keys(shares)[0];
    const shareTs = shares[channelId]?.[0]?.ts;
    if (!channelId || !shareTs) return;

    const res = await fetch(file.url_private, {
      headers: { Authorization: `Bearer ${process.env.SLACK_BOT_TOKEN}` },
    });
    const base64 = Buffer.from(await res.arrayBuffer()).toString("base64");

    const context = shares[channelId]?.[0]?.message_text || file.title || "";
    const description = await altText(base64, mediaType, context);

    await client.chat.postMessage({
      channel: channelId,
      thread_ts: shareTs,
      text: `🖼️ *Image description* (for screen-reader users):\n\n${description}`,
    });
  } catch (err) {
    console.error("alt-text error:", err);
  }
});

// ---------------------------------------------------------------------------
// /bridge command — preferences & help
// ---------------------------------------------------------------------------

app.command("/bridge", async ({ command, ack, respond }) => {
  await ack();
  const args = (command.text || "").trim();

  const langMatch = args.match(/^language\s+(.+)$/i);
  if (langMatch) {
    const language = langMatch[1].trim();
    setLanguage(command.user_id, language);
    await respond({
      response_type: "ephemeral",
      text: `Your language is now *${language}*. ✅ Use the *Translate with Bridge* shortcut on any message and I'll translate it — only you will see it.`,
    });
    return;
  }

  await respond({
    response_type: "ephemeral",
    text:
      "*Bridge — Slack for everyone* 💙\n" +
      "• `/bridge language <your language>` — set your translation language\n" +
      "• *Simplify with Bridge* (⋯ menu on any message) — plain-language rewrite\n" +
      "• *Translate with Bridge* (⋯ menu) — translate into your language\n" +
      "• Invite me to a channel and I'll add alt-text to every image\n" +
      "• DM me: _\"catch me up on #channel\"_ for a plain-language digest",
  });
});

// ---------------------------------------------------------------------------

(async () => {
  await initMcp(); // connect to the Bridge Accessibility MCP server
  await app.start();
  console.log("⚡ Bridge is running (Socket Mode)");
})();
