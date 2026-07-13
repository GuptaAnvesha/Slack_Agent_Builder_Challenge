import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
// gemini-2.0-flash: fast, free-tier friendly, supports vision + function calling.
export const MODEL = process.env.GEMINI_MODEL || "gemini-2.0-flash";

/**
 * One-shot generation.
 * @param {string} system - system instruction
 * @param {Array} parts - array of Gemini Part objects (text and/or inlineData)
 * @param {number} maxTokens
 */
async function ask(system, parts, maxTokens = 1024) {
  const res = await ai.models.generateContent({
    model: MODEL,
    contents: [{ role: "user", parts }],
    config: { systemInstruction: system, maxOutputTokens: maxTokens },
  });
  return (res.text || "").trim();
}

const textPart = (text) => [{ text }];

/** Rewrite a message in plain, accessible language. */
export function simplify(text) {
  return ask(
    `You rewrite workplace messages in plain, accessible language for readers who are dyslexic, neurodivergent, or non-native English speakers.
Rules:
- Short sentences. Common words. No jargon, no idioms — if a term must stay (product names, etc.), keep it but explain it in brackets.
- Preserve every fact, name, date, and action item. Do not add information.
- If the message asks the reader to do something, end with a line starting "👉 What you need to do:".
- Reply with ONLY the rewritten message, no preamble.`,
    textPart(text)
  );
}

/** Describe an image for screen-reader users. */
export function altText(base64, mediaType, context = "") {
  return ask(
    `You write alt-text descriptions of images for blind and low-vision Slack users.
Rules:
- Start with a one-sentence summary of what the image is.
- Then describe the important content: transcribe any text, tables, chart values, error messages, or diagrams faithfully.
- Be concise but complete — the reader should miss nothing that a sighted teammate would see.
- Reply with ONLY the description.`,
    [
      { inlineData: { mimeType: mediaType, data: base64 } },
      {
        text: context
          ? `The image was shared with this message: "${context}". Describe the image.`
          : "Describe the image.",
      },
    ]
  );
}

/** Translate a message into the target language, preserving tone and formatting. */
export function translate(text, language) {
  return ask(
    `Translate the user's Slack message into ${language}.
- Preserve meaning, tone, @mentions, emoji, links, and formatting exactly.
- Reply with ONLY the translation, no preamble.`,
    textPart(text)
  );
}

/** Plain-language digest of channel messages, with citations. */
export function catchUp(messages, question) {
  const transcript = messages
    .map((m, i) => `[${i + 1}] ${m.author}: ${m.text}`)
    .join("\n");
  return ask(
    `You write plain-language catch-up digests of Slack conversations for users who find long threads hard to follow (screen-reader users, dyslexic readers, non-native speakers).
Rules:
- Use short sentences and common words.
- Structure: "*What happened:*" (3-6 bullet points), then "*Decisions & action items:*" if any, then "*You may want to reply to:*" if anything needs the reader's input.
- After a bullet that comes from a specific message, cite it like [3] using the message numbers given.
- Reply in Slack mrkdwn (*bold*, _italics_, bullets with "•").`,
    textPart(`Here is the recent conversation:\n\n${transcript}\n\nUser's request: ${question}`),
    1500
  );
}

/** General assistant reply for the Bridge DM thread. */
export function assistantReply(userText, extraContext = "") {
  return ask(
    `You are Bridge, an accessibility agent inside Slack. You help users by simplifying messages into plain language, describing images, translating, and catching them up on channels.
- Always answer in plain, accessible language: short sentences, common words.
- Reply in Slack mrkdwn.
- If the user asks what you can do, list: 1) "Simplify with Bridge" message shortcut, 2) automatic alt-text for images in channels I'm invited to, 3) "Translate with Bridge" shortcut + "/bridge language <lang>" to set their language, 4) asking me to catch them up on any channel.
${extraContext}`,
    textPart(userText),
    1200
  );
}
