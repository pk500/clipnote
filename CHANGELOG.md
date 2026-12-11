# Changelog

All notable changes to this mod are listed here. Versions follow [Semantic Versioning](https://semver.org/).

## 1.7.0 — 2026-12-11

- The note count under the prompt (📝 5 notes) is now a button that opens the pane

## 1.6.1 — 2026-12-11

- Pin, Edit, Copy and Open are icons at the top right of each card; the row below keeps Label, Notebook and More
- A chat's note count, chat and project sit on the same line as its first section (TODAY · 3)

## 1.5.0 — 2026-12-11

- **Double-click** a note's text to edit it right in its card (desktop app)
- Card actions in one tidy row: Label, Notebook, Open, Copy, and a **More** menu (edit, pin, use in prompt, remember, title, tags, color, delete) in place of the panel of buttons
- Tags are added and removed in a small row that opens from More → Tags…

## 1.4.0 — 2026-12-11

- Chats are listed under the name the app gives them in its sidebar; a name given with Rename stays
- Cleaner pane: ＋ before the search, a search icon instead of a button, no key badges, line-style symbols in place of most emoji
- Everything in a row or card lines up: titles and tags are links in the text, the label shows once (in its menu)
- The mock-up screenshot is gone from the README until a real one replaces it

## 1.3.0 — 2026-12-11

- **Chats first**: the pane opens on a list of the chats that have notes; click one for its notes, **← All chats** to go back, **📚 All notes** for everything
- **One top bar**: search and **＋** on one line, then four chips: Label (with colors, pinned, remembered), Notebook, order or group, and **⋯ More**
- Summarize, Ask, the guide and the file tools moved into **⋯ More**; Delete asks first in a bar of its own
- Searching from the list of chats looks in every chat and groups what it finds by chat

## 1.2.0 — 2026-12-11

- Right-click text you saved before: **↗ Open the chat it was saved in** and **📎 Show in Clipnote**; on other text, **📎 Show this chat's notes**
- Click a note's title or top line in the pane to open the chat it came from

## 1.1.0 — 2026-12-11

- **Each chat keeps its own notes**: the pane opens on this chat; switch to all chats or any other chat by name. Chats are named after their first prompt, and can be renamed.
- **Labels**: To do, In progress, Fix me, Idea, Question, Done, and labels of your own, set from any card, `/note +label`, or by Claude
- **Tags** added and removed from a card's ⋯ More
- **Group by** day, chat, label or notebook; filter by label, pinned, remembered or no label
- Labels show in the Markdown files and exports, and backups keep labels and chat names

- Renamed to **Clipnote**; files now live in `~/Documents/Clipnote/`
- Welcome screen and **❔ Guide** listing every feature, with one-click restore, example notes and Open notes folder
- Restore finds backups saved under the old name
- Fixed: Claude's `search_notes` and `add_note` tools returned a result the engine refused

## 1.0.0 — 2026-12-08

First public release.

### Capture
- Right-click selected text → **Add to notes**, or **Add to notes with comment…**
- Right-click code → **Save code snippet**; a link → **Save link**; a reply → **Save this whole reply**
- `/note` with quick-add syntax: `@Notebook`, `Notebook:`, `!` to pin, `#tags`
- **＋ New** in the pane to write a note from scratch
- Claude can save notes for you through the `add_note` tool

### Organize
- Notebooks (Inbox, Work, Ideas, Learning, plus your own)
- `#tags` as clickable filter chips
- Colors, pins, and filters by notebook, chat, project, color, pinned and remembered
- Search across titles, comments, text, tags and projects
- Edit any note; Undo after delete

### Claude's help
- Short titles written by Claude (Haiku) for long notes
- **Summarize** the notes in view into a new summary note (Sonnet)
- **Ask your notes**: answers drawn only from your notes, which you can save as a note
- **Remember in every chat**: chosen notes go into the system prompt of new chats
- `search_notes` tool so Claude can look things up in your notes mid-chat

### Files
- One Markdown file per notebook in `~/Documents/Clipnote/`
- Two-way sync: edits, new `## ` sections, deletions and moves in those files come back
- Export one Markdown file per note with YAML front matter (Obsidian, Notion)
- JSON backups (daily automatic, 14 kept) and restore

### Interface
- Card layout with groups (Pinned, Today, Yesterday, This week, Earlier)
- Markdown and code rendering, "Show more" for long notes
- Keyboard shortcuts in the pane: `n` `a` `s` `u` `r`
- Note count in the status line
- **Open** jumps back to the message in this chat, or opens the chat a note came from
