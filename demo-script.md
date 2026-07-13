# Bridge — 3-Minute Demo Video Script

> Judges spend 5–7 min per project. The first 60 seconds decide everything.
> Record at 1080p, Slack in light mode, hide personal bookmarks/sidebar clutter.
> Tools: OBS Studio (free) or Windows Game Bar (Win+Alt+R). Talk over it live or record voiceover after.

---

## 0:00–0:20 — The hook (say this over a title card or your face)

> "Over a billion people live with a disability, and millions more work in a
> second language. In Slack, every screenshot without a description, every
> jargon-filled announcement, every fast-moving thread quietly excludes
> someone. This is Bridge — an AI agent that makes every Slack conversation
> accessible to every teammate, automatically."

## 0:20–0:50 — Wow moment #1: automatic alt-text (screen recording)

- Be in `#general` with Bridge already invited.
- Drag in a screenshot (use one with text — an error dialog or a chart).
- **Show Bridge's threaded reply appearing**: the faithful description, text transcribed.

> "A blind teammate using a screen reader normally hits a dead end at an
> image. Bridge describes every image automatically — transcribing error
> messages, chart values, everything a sighted teammate would see. No one
> has to remember to write alt-text; it's just there."

## 0:50–1:20 — Wow moment #2: one-click plain language

- Post a dense, jargon-heavy message (pre-write it, e.g. a corporate
  announcement full of acronyms and idioms).
- Hover → ⋯ → **Simplify with Bridge** → the ephemeral plain version appears.

> "For dyslexic or neurodivergent teammates, or anyone working in their
> second language, dense messages are a wall. One click — and Bridge rewrites
> it in plain language, ending with exactly what you need to do. And it's
> ephemeral: only you see it. Nobody is publicly marked as needing help."

## 1:20–1:50 — Wow moment #3: translation with memory

- Type `/bridge language Hindi` → confirmation appears.
- Use ⋯ → **Translate with Bridge** on a message → Hindi translation appears.

> "Bridge remembers your language. Set it once, translate anything in one
> click — mentions, formatting, and tone preserved."

## 1:50–2:35 — The centerpiece: the autonomous agent (all 3 technologies)

- Open **Bridge** from the sidebar (the AI assistant pane).
- Type: **"Find where we discussed the launch date and explain it to me
  simply in Hindi."**
- Let the status updates show on screen: *is searching the workspace…* →
  *is reading the conversation…* → *is putting it in plain language…* →
  *is translating…* → final cited answer.

> "And this is where Bridge becomes a true agent. I asked one question —
> watch the status bar. Bridge is autonomously chaining tools: searching the
> workspace with Slack's Real-Time Search API, reading the thread,
> simplifying, then translating — with Claude deciding each step. And those
> accessibility tools? They run on a standalone MCP server that Bridge
> consumes as an MCP client — the same server plugs into Claude Desktop
> unchanged. Slack AI capabilities, the Real-Time Search API, and MCP —
> all three, working as one."

## 2:35–3:00 — Close (architecture diagram on screen)

> "Bridge is built with Bolt for JavaScript, an agentic tool-use loop, and
> privacy by design — accommodations are always private to the person who
> needs them. Accessibility isn't a feature you add later. With Bridge,
> it's built into the conversation itself. Bridge — every message, for
> everyone."

---

## Pre-recording checklist
- [ ] Seed `#general` with a realistic fake conversation **including a message
      deciding a launch date** (so the 1:50 agent demo has something to find)
- [ ] Pre-write the jargon message for the Simplify demo
- [ ] Have a text-heavy screenshot ready to drag in
- [ ] Bridge running (`npm start`) and invited to the channel
- [ ] Do ONE full dry run — the agent demo takes ~15–30s live; if it feels
      slow on camera, cut the wait with a simple jump cut
- [ ] Upload to YouTube as **Public or Unlisted** and test the link in an
      incognito window
