# 📎 Clipnote

**Notes for Claude Code.** Select anything in a chat, right-click, and it's saved: text, code, links or a whole reply. Notes live in a pane beside the chat, sorted into notebooks you can search, tag, color and pin. Claude can summarize them, answer questions from them, and keep the ones you choose in mind in every new chat. Every notebook is also a plain Markdown file you can edit in Obsidian, VS Code or any editor, and the edits come back.

## Features at a glance

- **Save from any chat**: right-click selected text → Add to notes (with or without a comment), save a whole reply, `/note …`, or just ask Claude.
- **Chats first**: the pane lists every chat that has notes, by its app name; click one to see its notes.
- **Organize**: notebooks, labels (To do, In progress, Fix me, Idea, Question, Done, or your own), #tags, colors and pins.
- **Search and filter** across every chat, or inside one.
- **Edit in place**: double-click a note, or use the ✎ icon at a card's top right (📌 pin · ✎ edit · ⧉ copy · ↗ open its chat).
- **Back to the source**: open the chat a note came from, from the pane or by right-clicking saved text.
- **Claude helps**: titles, ✨ Summarize, 🔎 Ask your notes, and notes kept in mind in every chat.
- **Plain files**: every notebook is a Markdown file in `~/Documents/Clipnote/`, synced both ways; export, backup and restore.
- **One click away**: **📝 5 notes** under the prompt opens the pane.

> A mod (hooks plugin) for Claude Code. The mods API is in early access, so behavior may change between Claude Code releases. Built and tested with Claude Code 2.1.335.

## Install

At the prompt of a Claude Code session:

```
/plugin install clipnote --marketplace pk500/clipnote
```

Answer `y` to add the marketplace, then pick a scope (user scope makes it available in every session).

From a shell:

```bash
claude plugin install clipnote --marketplace pk500/clipnote
```

Then open the Clipnote pane with `/notes`.

## Saving notes

| How | What it saves |
| --- | --- |
| Select text → right-click → **📝 Add to notes** | The selection, into the notebook you're viewing (Inbox by default) |
| Select text → right-click → **✍️ Add to notes with comment…** | The selection, plus your comment, title and notebook |
| Right-click a code block → **🧩 Save code snippet** | The code, kept as a code block |
| Right-click a link → **🔗 Save link** | The link with its text as the title |
| Right-click a reply → **💬 Save this whole reply** | The whole reply block |
| `/note your text` | Typed text (see quick add below) |
| `/note` with nothing after it | The text you last selected (terminal, fullscreen mode) |
| **＋ New** in the pane | A note you write from scratch |
| Ask Claude: "save this to my notes" | Claude saves it with its `add_note` tool |

The right-click menu is the desktop app's. In the terminal, use `/note`.

### Finding it again from the chat

Select text you saved before and right-click:

- **↗ Open the chat it was saved in** opens the chat the note came from, or scrolls to the message when it's this chat.
- **📎 Show in Clipnote** opens the pane on that note, shown in full.

On text that isn't in a note, **📎 Show this chat's notes** opens the pane on this chat.

### Quick add

```
/note @Work +todo ! ship the invoice fix #billing
```

- `@Notebook` files the note in a notebook, and makes the notebook if it's new.
- `Notebook:` at the start does the same for a notebook that already exists, so `ideas: dark mode` goes to Ideas. A word that isn't a notebook, as in `Note: …`, stays part of the text.
- `+label` sets a label: `+todo`, `+doing`, `+fixme`, `+idea`, `+question`, `+done`, or any word, which makes a new label.
- `!` pins it.
- `#tags` anywhere in the text become tags.

## The Clipnote pane

- **Chats first.** The pane opens on a list of every chat that has notes: this chat on top, then the rest, newest first (or by most notes, or A to Z). Each row shows the chat's name, how many notes and how recent, its latest note, and its labels at a glance.
- **Chats keep the name the app gives them** in its sidebar (read from the chat's transcript), or a name you give with **✎ Rename**; before either, a chat is named after its first prompt.
- **Click a chat** to see its notes. **← All chats** goes back, **✎ Rename** names the chat, **↗ Open chat** jumps into it. **All notes** shows everything at once.
- **One top bar**: **＋** to write a note, then search (⌕), and four chips: **Label**, **Notebook**, order or group, and **More**. On the list of chats, search and filters look in every chat and group what they find by chat; inside a chat they look in that chat.
- **Welcome screen** while you have no notes: every feature at a glance, **↺ Restore** when a backup is found, **🧪 Add example notes** to try things out, and **📂 Open notes folder**. With notes, **More → What Clipnote can do** shows the same guide.
- **Labels** mark where a note stands: ☐ To do · 🔄 In progress · 🐞 Fix me · 💡 Idea · ❓ Question · ✅ Done. **＋ New label…** makes your own; start it with an emoji for its icon (🚀 Shipped). Set a label from the **Label** chip under any card.
- **Tags**: write `#tags` in a note, or add them from a card's **More → Tags…** (and take them off there). Click a tag to see every note with it.
- **Group** a chat's notes by day (Pinned, Today, Yesterday, This week, Earlier), label or notebook; **📚 All notes** can also group by chat.
- **Cards** show their notebook, project, age and chat on the top line. Notes are drawn as Markdown, with code highlighted, and long notes fold behind **Show more**.
- **Search** across titles, comments, text, labels, tags and project names.
- **Filters**: label (also pinned, remembered, no label, and color), notebook and tag. **✕ Clear filters** clears them.
- **Click a note's title or its top line** to open the chat it came from.
- **On each card**, top right: **📌** pin or unpin · **✎** edit · **⧉** copy · **↗** open the chat it came from. Below: **Label**, **Notebook** (moves it) and **More**: Use in prompt, Remember in every chat, a title from Claude, Tags, Color and Delete.
- **Double-click a note's text** to edit it right in its card (desktop app).
- **↗ Open** scrolls this chat back to the message a note came from. For a note from another chat, it opens that chat in the desktop app, or resumes it in the terminal.
- **Undo** appears after a delete, including Delete all.
- **⋯ More** holds ✨ Summarize, 🔎 Ask, the guide, Open notes folder, Export, Back up, Restore, Sync and Delete (which asks first).
- **Esc** takes you from the pane back to the chat.
- Under the prompt, **📝 12 notes · 🧠 2** shows how many notes you have; click it to open the pane.

## Claude's help

| Feature | What it does | Model |
| --- | --- | --- |
| Titles | Writes a short title for notes over about 120 characters. **⋯ → ✨** writes a new one. | Haiku |
| ✨ Summarize | Summarizes the notes in view (after filters) into a new note with key points and to-dos | Sonnet |
| 🔎 Ask | Answers your question using only your notes, names the notes it used, and lets you save the answer | Sonnet |
| `/notes-ask <question>` | Ask from the prompt; the answer prints in the chat | Sonnet |
| 🧠 Remember in every chat | Puts the note in the system prompt of every new chat (up to about 8,000 characters across all remembered notes), and tells the current chat right away | — |
| `search_notes` tool | Claude looks things up in your notes when you ask about something you saved, by words, notebook, tag or label | — |
| `add_note` tool | Claude saves a note when you ask it to, with a label and tags if you name them | — |

These calls count toward your Claude usage like any other request.

## Files

Every notebook is written to `~/Documents/Clipnote/<Notebook>.md`. Each note is a section:

```markdown
<!-- note:mabc123-x7k2p9 -->
## 📝 Deploy checklist
_2026-12-08 10:30 · from shop · 📌 pinned · #deploy_

Build, test, tag the release, push the image.
<!-- /note -->
```

**Two-way sync.** You can edit these files in any editor. Within about 10 seconds, and before any change made in Claude, the mod reads back:

- changed titles (the `## ` line) and text
- new `## Heading` sections, which become new notes
- deleted sections, which delete those notes (**Undo** brings them back)
- sections moved to another notebook's file
- a new `<Name>.md` file, which becomes a new notebook

The `<!-- note:… -->` markers tie a section to its note: leave them in place. The italic meta line under each heading is rewritten by the mod, so edits to it are ignored.

**Export.** `/notes-export`, or **⤓ Export** in the pane, writes one Markdown file per note with YAML front matter (title, created, notebook, tags, project, pinned, color) to `~/Documents/Clipnote/Export <date>/<Notebook>/`. Open that folder as an Obsidian vault, or use Notion's **Import → Markdown**.

**Backups.** A JSON backup is saved automatically once a day to `~/Documents/Clipnote/Backups/`, and the newest 14 automatic ones are kept. `/notes-backup` saves one by hand, and backups you make yourself are never pruned. `/notes-restore [path]` adds back the notes from a backup that are missing now (the newest backup when no path is given). Notes you already have are left as they are.

## Commands

| Command | Does |
| --- | --- |
| `/notes` | Open the Clipnote pane |
| `/note [@Notebook] [+label] [!] text` | Add a note; with no text, add your selection |
| `/notes-ask <question>` | Ask your notes |
| `/notes-export` | Export for Obsidian / Notion |
| `/notes-backup` | Save a JSON backup |
| `/notes-restore [path]` | Restore missing notes from a backup |

## Privacy

- Notes are stored on your machine: in Claude Code's plugin store, and as Markdown and JSON files under `~/Documents/Clipnote/`.
- Notes are sent to Anthropic's API only when you use a Claude feature: a title, Summarize, Ask, Claude's `search_notes` tool, or notes you marked 🧠 Remember.
- The mod makes no other network requests.

## Limits

- Text selection can't pop up a button by itself. Saving goes through the right-click menu or `/note`.
- **Save this whole reply** works on replies that have been drawn on screen since the mod loaded.
- **↗ Open** for a note from another desktop chat uses the app's `claude://code/continue` link. That chat opens, but it isn't scrolled to the message, and archived chats don't open.
- A note saved with `/note typed text` has no message to scroll back to.
- Turning 🧠 Remember on adds the note to *new* chats' system prompts. The current chat gets it as a message instead, because a running chat's system prompt is fixed.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md). In short:

```bash
claude --plugin-dir .
```

```bash
claude plugin validate .
```

```bash
claude plugin test .
```

## License

[MIT](LICENSE)
