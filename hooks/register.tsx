import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderSurface, Timer } from 'claude-code'

import type { Chat, Composer, Label, Note, NoteColor, NoteKind, View } from '../types'

// ============================================================================
// Constants and state
// ============================================================================

const PLUGIN = 'clipnote'
const PANE = 'clipnote'
const TITLE = 'Clipnote'
const STORE_NOTES = 'notes' // $.store: the notes, kept across sessions
const STORE_NOTEBOOKS = 'notebooks' // $.store: notebook names, in order
const STORE_LAST_BACKUP = 'lastBackup' // $.store: ISO time of the last automatic backup
const STORE_SYNC_LOCK = 'syncLock' // $.store: ms time a session started reading the files
const MD_DIR = 'Documents/Clipnote' // under the home folder
const LEGACY_MD_DIR = 'Documents/Claude Notes' // where the mod kept its files when it was called chat-notes
const EXAMPLE_TAG = 'example'
const STORE_LABELS = 'labels' // $.store: the labels the person made
const STORE_CHATS = 'chats' // $.store: chat names by session id
const HERE = 'here'
const FROM_FILES = '__files__'
const NO_LABEL = '__none__'
const ONLY_PINNED = '__pinned__'
const ONLY_REMEMBERED = '__remembered__'
const NEW_LABEL = '__new_label__'
const BUILTIN_LABELS: Label[] = [
  { id: 'todo', name: 'To do', icon: '☐' },
  { id: 'doing', name: 'In progress', icon: '🔄' },
  { id: 'fixme', name: 'Fix me', icon: '🐞' },
  { id: 'idea', name: 'Idea', icon: '💡' },
  { id: 'question', name: 'Question', icon: '❓' },
  { id: 'done', name: 'Done', icon: '✅' },
]
const DEFAULT_NOTEBOOKS = ['Inbox', 'Work', 'Ideas', 'Learning']
const INBOX = 'Inbox'
const NEW_NOTEBOOK = '__new__'
const ALL = '__all__'
const OPEN_LINK = 'clipnote://open'
const TAG_LINK = 'clipnote://tag/'
const DESKTOP_SESSION = /^local_[A-Za-z0-9-]{1,64}$/
const LONG_CHARS = 500
const LONG_LINES = 8
const TITLE_MODEL = 'haiku'
const SMART_MODEL = 'sonnet'
const SYNC_EVERY_MS = 10_000
const BACKUP_EVERY_MS = 24 * 3600_000
const BACKUPS_KEPT = 14
const REMEMBER_BUDGET = 8_000
const TOOL_SEARCH = 'search_notes'
const TOOL_ADD = 'add_note'

const notes = atom({ plugin: 'clipnote', key: 'notes' } as const, [], {
  shape: 'notes-4',
})
const notebooksRef = { plugin: 'clipnote', key: 'notebooks' } as const
const viewRef = { plugin: 'clipnote', key: 'view' } as const
const composerRef = { plugin: 'clipnote', key: 'composer' } as const
const menuRef = { plugin: 'clipnote', key: 'menuFor' } as const
const expandedRef = { plugin: 'clipnote', key: 'expanded' } as const
const undoRef = { plugin: 'clipnote', key: 'undo' } as const
const busyRef = { plugin: 'clipnote', key: 'busy' } as const
const confirmRef = { plugin: 'clipnote', key: 'confirmClear' } as const
const askRef = { plugin: 'clipnote', key: 'ask' } as const
const toolsRef = { plugin: 'clipnote', key: 'isToolsOpen' } as const
const guideRef = { plugin: 'clipnote', key: 'isGuideOpen' } as const
const labelsRef = { plugin: 'clipnote', key: 'labels' } as const
const chatsRef = { plugin: 'clipnote', key: 'chats' } as const
const namingRef = { plugin: 'clipnote', key: 'naming' } as const

// The labels as last loaded: the Markdown files and Claude's tools name them too.
let labelCache: Label[] = BUILTIN_LABELS
const labelOf = (n: Note) => (n.status ? labelCache.find(l => l.id === n.status) : undefined)
const labelText = (l: Label) => `${l.icon} ${l.name}`
/** A label named by id or name, any case and spacing: "fixme", "Fix me", "in-progress". */
const findLabel = (raw: string, labels: Label[] = labelCache) => {
  const key = raw.trim().toLowerCase().replace(/[\s_-]+/g, '')
  if (key === '') return undefined
  return labels.find(l => l.id.toLowerCase().replace(/[\s_-]+/g, '') === key || l.name.toLowerCase().replace(/[\s_-]+/g, '') === key)
}

const DEFAULT_VIEW: View = { notebook: '', scope: 'all', chat: '', status: '', groupBy: 'day', tag: '', query: '', project: '', color: '' }

/** A stored view, with 1.0's scope moved to the chat and label filters. */
const viewOf = (stored: Partial<View> | null | undefined): View => {
  const v: View = { ...DEFAULT_VIEW, ...(stored ?? {}) }
  if (v.scope === 'chat') return { ...v, scope: 'all', chat: HERE }
  if (v.scope === 'pinned') return { ...v, scope: 'all', status: ONLY_PINNED }
  if (v.scope === 'remembered') return { ...v, scope: 'all', status: ONLY_REMEMBERED }
  return v
}

// The text of each assistant reply block as the transcript drew it, by row id,
// so "Save this reply" can file the whole block. Lost on reload; refilled as rows draw.
const replies = new Map<string, string>()
const remember = (id: string, text: string) => {
  replies.delete(id)
  replies.set(id, text)
  if (replies.size > 400) replies.delete(replies.keys().next().value as string)
}

let syncTimer: Timer | undefined
let isPulling = false

// ============================================================================
// Pure helpers
// ============================================================================

const isNote = (n: unknown): n is Note =>
  typeof n === 'object' &&
  n !== null &&
  typeof (n as Note).id === 'string' &&
  typeof (n as Note).text === 'string' &&
  typeof (n as Note).at === 'string'

const asNotes = (v: unknown): Note[] => (Array.isArray(v) ? v.filter(isNote) : [])

const asNames = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.trim() !== '') : []

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

const notebookOf = (n: Note) => n.notebook || INBOX

const folderName = (cwd?: string) =>
  cwd ? (cwd.replace(/\/+$/, '').split('/').pop() ?? cwd) : undefined

const pad = (n: number) => String(n).padStart(2, '0')
const stamp = (iso: string) => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const fileStamp = (d = new Date()) => stamp(d.toISOString()).replace(' ', ' ').replace(':', '')

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

const ago = (iso: string, now = new Date()) => {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const s = Math.max(0, Math.round((now.getTime() - t) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (t >= startOfDay(now)) return `${Math.floor(s / 3600)}h ago`
  const days = Math.round((startOfDay(now) - startOfDay(new Date(t))) / 86_400_000)
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days}d ago`
  return stamp(iso).slice(0, 10)
}

const groupOf = (iso: string, now = new Date()) => {
  const t = new Date(iso).getTime()
  const today = startOfDay(now)
  if (t >= today) return 'Today'
  if (t >= today - 86_400_000) return 'Yesterday'
  if (t >= today - 6 * 86_400_000) return 'This week'
  return 'Earlier'
}

const TAG = /(?:^|[\s(])#([\p{L}\p{N}_-]{1,40})/gu
const tagsOf = (n: Note) => {
  // Code is full of '#' that are not tags: read tags from the comment alone there.
  const source = n.kind === 'code' ? (n.comment ?? '') : `${n.comment ?? ''}\n${n.title ?? ''}\n${n.text}`
  const found = new Set<string>()
  for (const m of source.matchAll(TAG)) found.add((m[1] ?? '').toLowerCase())
  for (const t of n.tags ?? []) found.add(t.toLowerCase())
  found.delete('')
  return [...found]
}

/** Pinned first, then newest first. */
const ordered = (list: Note[]) =>
  [...list].sort(
    (a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false) || b.at.localeCompare(a.at),
  )

const fence = (code: string) => (code.trimStart().startsWith('```') ? code : `\`\`\`\n${code}\n\`\`\``)
const quote = (text: string) => text.replace(/^/gm, '> ')
const unquote = (lines: string[]) => lines.map(l => l.replace(/^> ?/, '')).join('\n')

/** The body as a card draws it: quoted under a comment, or fenced code. */
const bodyOf = (n: Note) => {
  if (n.kind === 'code') return fence(n.text)
  return n.comment ? quote(n.text) : n.text
}
/** Comment and body together: what a card and a Markdown file show. */
const contentOf = (n: Note) => [n.comment, bodyOf(n)].filter(Boolean).join('\n\n')
/** What Copy and "Use in prompt" take. */
const plainOf = (n: Note) =>
  [n.comment, n.kind === 'code' ? fence(n.text) : n.text].filter(Boolean).join('\n\n')

const isLong = (text: string) => text.length > LONG_CHARS || text.split('\n').length > LONG_LINES

/** A short preview that keeps code fences closed. */
const clip = (text: string) => {
  let out = text.split('\n').slice(0, LONG_LINES).join('\n')
  if (out.length > LONG_CHARS) out = `${out.slice(0, LONG_CHARS).trimEnd()}…`
  if ((out.match(/```/g) ?? []).length % 2 === 1) out += '\n```'
  return out
}

const KIND_ICON: Record<NoteKind, string> = {
  text: '📝',
  code: '🧩',
  reply: '💬',
  summary: '✨',
  manual: '✍️',
  link: '🔗',
  answer: '🔎',
}
const ICONS = new RegExp(`^(?:${Object.values(KIND_ICON).join('|')})\\s*`, 'u')

const COLORS: NoteColor[] = ['red', 'yellow', 'green', 'blue', 'purple']
const COLOR_DOT: Record<NoteColor, string> = { red: '🔴', yellow: '🟡', green: '🟢', blue: '🔵', purple: '🟣' }
const COLOR_THEME = {
  red: 'error',
  yellow: 'warning',
  green: 'success',
  blue: 'suggestion',
  purple: 'planMode',
} as const satisfies Record<NoteColor, string>

const isColor = (v: string): v is NoteColor => (COLORS as string[]).includes(v)

const safeFile = (name: string) =>
  name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^\.+/, '').trim().slice(0, 80) || INBOX

const haystack = (n: Note) =>
  [n.title, n.comment, n.text, folderName(n.cwd), notebookOf(n), labelOf(n)?.name, ...tagsOf(n).map(t => `#${t}`)]
    .join('\n')
    .toLowerCase()

const matches = (n: Note, view: View, here: string) => {
  if (view.notebook && notebookOf(n) !== view.notebook) return false
  if (view.scope === 'chat' && n.sessionId !== here) return false
  if (view.scope === 'pinned' && !n.pinned) return false
  if (view.scope === 'remembered' && !n.remember) return false
  if (view.chat === HERE && n.sessionId !== here) return false
  if (view.chat === FROM_FILES && n.sessionId) return false
  if (view.chat && view.chat !== ALL && view.chat !== HERE && view.chat !== FROM_FILES && n.sessionId !== view.chat) return false
  if (view.status === NO_LABEL && n.status) return false
  if (view.status === ONLY_PINNED && !n.pinned) return false
  if (view.status === ONLY_REMEMBERED && !n.remember) return false
  if (view.status && !view.status.startsWith('__') && n.status !== view.status) return false
  if (view.tag && !tagsOf(n).includes(view.tag)) return false
  if (view.project && folderName(n.cwd) !== view.project) return false
  if (view.color && n.color !== view.color) return false
  const q = view.query.trim().toLowerCase()
  return q === '' || haystack(n).includes(q)
}

/** The notes holding any of the question's words, most words first, newest first among equals. */
const rankHits = (list: Note[], question: string) => {
  const words = [...new Set(question.toLowerCase().split(/[^\p{L}\p{N}#_-]+/u).filter(w => w.length > 1))]
  return ordered(list)
    .map(n => {
      const hay = haystack(n)
      return { n, score: words.filter(w => hay.includes(w)).length }
    })
    .filter(s => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(s => s.n)
}

/** As rankHits, then every other note, newest first: what an answer may draw on. */
const rank = (list: Note[], question: string) => {
  const hits = rankHits(list, question)
  const hitIds = new Set(hits.map(n => n.id))
  return [...hits, ...ordered(list).filter(n => !hitIds.has(n.id))]
}

/** Notes as plain text for Claude to read, within a character budget. */
const forModel = (list: Note[], budget: number) => {
  const blocks: string[] = []
  for (const n of list) {
    const tags = tagsOf(n)
    const block = [
      `<note id="${n.id}" notebook="${notebookOf(n)}" date="${stamp(n.at)}"${n.title ? ` title="${n.title.replace(/"/g, "'")}"` : ''}${tags.length ? ` tags="${tags.join(' ')}"` : ''}${labelOf(n) ? ` label="${labelOf(n)?.name}"` : ''}${n.cwd ? ` project="${folderName(n.cwd)}"` : ''}>`,
      plainOf(n),
      '</note>',
    ].join('\n')
    if (block.length > budget) break
    budget -= block.length
    blocks.push(block)
  }
  return blocks
}

// ---------- quick add: /note @Work ! #idea text ----------

const parseQuickAdd = (raw: string, books: string[]) => {
  let rest = raw.trim()
  let notebook: string | undefined
  let isNewNotebook = false
  let pinned = false
  let label: string | undefined
  for (let i = 0; i < 4; i++) {
    const plus = /^\+(\p{L}\S{0,29})\s+/u.exec(rest)
    if (plus && !label) {
      label = plus[1] ?? ''
      rest = rest.slice(plus[0].length)
      continue
    }
    const at = /^@(\S{1,40})\s+/u.exec(rest)
    if (at && !notebook) {
      const name = at[1] ?? ''
      const known = books.find(b => b.toLowerCase() === name.toLowerCase())
      notebook = known ?? name
      isNewNotebook = !known
      rest = rest.slice(at[0].length)
      continue
    }
    const colon = /^([^\s:]{1,40}):\s+/u.exec(rest)
    const named = colon ? books.find(b => b.toLowerCase() === (colon[1] ?? '').toLowerCase()) : undefined
    if (colon && named && !notebook) {
      notebook = named
      rest = rest.slice(colon[0].length)
      continue
    }
    const bang = /^!\s+/.exec(rest)
    if (bang) {
      pinned = true
      rest = rest.slice(bang[0].length)
      continue
    }
    break
  }
  return { text: rest.trim(), notebook, isNewNotebook, pinned, label }
}

// ---------- the Markdown files, both ways ----------

const META = /^_.*_$/

const notebookMarkdown = (name: string, list: Note[]) =>
  [
    `# ${name}`,
    '',
    `_${list.length} note${list.length === 1 ? '' : 's'} · kept by Clipnote for Claude Code. You can edit this file: change a title or text, add a "## New note" section, delete a section, or move one to another notebook's file. The Clipnote pane picks it up within seconds._`,
    '',
    ...ordered(list).flatMap(n => {
      const tags = tagsOf(n)
      const meta = [
        stamp(n.at),
        labelOf(n) ? labelText(labelOf(n) as Label) : '',
        folderName(n.cwd) ? `from ${folderName(n.cwd)}` : '',
        n.pinned ? '📌 pinned' : '',
        n.remember ? '🧠 remembered' : '',
        n.color ? `${COLOR_DOT[n.color]} ${n.color}` : '',
        tags.length ? tags.map(t => `#${t}`).join(' ') : '',
      ].filter(Boolean).join(' · ')
      return [
        `<!-- note:${n.id} -->`,
        `## ${KIND_ICON[n.kind ?? 'text']} ${n.title ?? stamp(n.at)}`,
        `_${meta}_`,
        '',
        contentOf(n),
        '<!-- /note -->',
        '',
      ]
    }),
  ].join('\n')

type Parsed = { id?: string; title: string; content: string }

const parseNotebook = (md: string): Parsed[] => {
  const out: Parsed[] = []
  let block: { id?: string; lines: string[] } | null = null
  const flush = () => {
    if (!block) return
    const head = block.lines.findIndex(l => l.startsWith('## '))
    if (head >= 0) {
      const rest = block.lines.slice(head + 1)
      while (rest.length > 0 && rest[0]?.trim() === '') rest.shift()
      if (block.id && rest.length > 0 && META.test(rest[0]?.trim() ?? '')) rest.shift()
      out.push({
        ...(block.id ? { id: block.id } : {}),
        title: (block.lines[head] ?? '').slice(3).trim().replace(ICONS, '').trim(),
        content: rest.join('\n').trim(),
      })
    }
    block = null
  }
  for (const line of md.split('\n')) {
    const open = /^<!-- note:([A-Za-z0-9_-]{1,80}) -->\s*$/.exec(line)
    if (open) {
      flush()
      block = { id: open[1], lines: [] }
      continue
    }
    if (/^<!-- \/note -->\s*$/.test(line)) {
      flush()
      continue
    }
    if (line.startsWith('## ') && (!block || !block.id)) {
      flush()
      block = { lines: [line] }
      continue
    }
    block?.lines.push(line)
  }
  flush()
  return out
}

/** Reads an edited section back into its note: title, comment and body. */
const applyParsed = (n: Note, p: Parsed, notebook: string): Note => {
  const next: Note = { ...n, notebook }
  if (p.title === '' || p.title === stamp(n.at)) delete next.title
  else next.title = p.title
  if (p.content !== contentOf(n)) {
    let text = p.content
    let comment = ''
    if (n.kind === 'code') {
      const m = /```[\s\S]*```\s*$/.exec(p.content)
      if (m) {
        text = m[0].trim()
        comment = p.content.slice(0, m.index).trim()
      }
    } else if (n.comment) {
      const lines = p.content.split('\n')
      let j = lines.length
      while (j > 0 && /^>/.test(lines[j - 1] ?? '')) j--
      if (j < lines.length) {
        text = unquote(lines.slice(j))
        comment = lines.slice(0, j).join('\n').trim()
      } else {
        text = n.text
        comment = p.content
      }
    }
    next.text = text || n.text
    if (comment) next.comment = comment
    else delete next.comment
  }
  if (next.title !== n.title || next.text !== n.text || next.comment !== n.comment || next.notebook !== n.notebook) {
    next.updatedAt = new Date().toISOString()
  }
  return next
}

// ============================================================================
// Storage: $.store is the record, the atom mirrors it for drawing,
// and every change rewrites the Markdown files.
// ============================================================================

/** Writes a new list: store, the pane, the files, the status line. */
async function commit($: EngineInterface, change: (list: Note[]) => Note[]) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const held = await $.store.get(STORE_NOTES, { isVersioned: true })
    const next = change(asNotes(held.value))
    const { isSet } = await $.store.set(STORE_NOTES, next, { ifVersion: held.version })
    if (isSet) {
      await update($, notes, () => next)
      await writeMarkdown($, next)
      showStatus($, next)
      return next
    }
  }
  throw new Error('Could not save notes: the store kept changing')
}

/** Every change made in Claude: first takes in what was edited in the files. */
async function changeNotes($: EngineInterface, change: (list: Note[]) => Note[]) {
  await pullFileEdits($)
  return commit($, change)
}

/** "📝 5 notes · 🧠 1": what the footer button under the prompt reads. */
const countLine = (list: Note[]) => {
  const kept = list.filter(n => n.remember).length
  return `📝 ${list.length} note${list.length === 1 ? '' : 's'}${kept ? ` · 🧠 ${kept}` : ''}`
}

// The count now lives in a button in the prompt footer (SessionMode), which opens the pane;
// the plain status line from earlier versions is cleared.
function showStatus($: EngineInterface, _list: Note[]) {
  $.ui.status(undefined)
}

async function loadNotebooks($: EngineInterface) {
  const stored = asNames(await $.store.get(STORE_NOTEBOOKS))
  const names = stored.length > 0 ? stored : DEFAULT_NOTEBOOKS
  await $.state.set(notebooksRef, names)
  return names
}

// ---------- labels, tags and chats ----------

const isLabel = (v: unknown): v is Label =>
  !!v && typeof v === 'object' && typeof (v as Label).id === 'string' && typeof (v as Label).name === 'string' && typeof (v as Label).icon === 'string'
const asLabels = (v: unknown): Label[] => (Array.isArray(v) ? v.filter(isLabel) : [])
const asChats = (v: unknown): Record<string, Chat> => {
  const out: Record<string, Chat> = {}
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out
  for (const [id, c] of Object.entries(v as Record<string, unknown>)) {
    const chat = c as Partial<Chat> | null
    if (!chat || typeof chat.title !== 'string') continue
    out[id] = { title: chat.title, at: typeof chat.at === 'string' ? chat.at : '' }
    if (chat.source === 'app' || chat.source === 'user' || chat.source === 'prompt') out[id] = { ...out[id], source: chat.source }
  }
  return out
}
const EMOJI_HEAD = /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s*/u

/** "#Bug, api  #ui" → ['bug', 'api', 'ui'] */
const cleanTags = (raw: string) => [
  ...new Set(
    raw
      .split(/[\s,]+/)
      .map(t => t.replace(/^#+/, '').toLowerCase().replace(/[^\p{L}\p{N}_/-]/gu, ''))
      .filter(t => t.length > 0 && t.length <= 30),
  ),
]

const clipLine = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

/** The first line of a prompt, short enough to name a chat by. */
const chatTitleOf = (prompt: string) => {
  const line = (prompt.split('\n').find(l => l.trim() !== '') ?? '').replace(/\s+/g, ' ').trim()
  return line.length > 60 ? `${line.slice(0, 59)}…` : line
}

/** A chat's name: its first prompt or the name given, else its project and the time of its first note. */
const chatLabel = (chats: Record<string, Chat>, list: Note[], id: string, here: string) => {
  if (chats[id]?.title) return chats[id]?.title ?? ''
  const first = list.filter(n => n.sessionId === id).sort((a, b) => a.at.localeCompare(b.at))[0]
  return first ? `${folderName(first.cwd) ?? 'Chat'} · ${stamp(first.at).slice(5)}` : id === here ? 'This chat' : 'A chat'
}

const squash = (text: string) => text.replace(/[`*_>#~-]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()

/** The newest note that holds this text, or that this text holds. */
const noteHolding = (list: Note[], text: string) => {
  const wanted = squash(text)
  if (wanted.length < 6) return undefined
  return [...list]
    .sort((a, b) => b.at.localeCompare(a.at))
    .find(n => {
      const kept = squash(plainOf(n))
      return kept.includes(wanted) || (kept.length >= 12 && wanted.includes(kept))
    })
}

/** Opens the pane on one note (searched for, shown in full), or on this chat's notes. */
async function showInPane($: EngineInterface, note?: Note) {
  if (note) {
    const key = (note.title ?? plainOf(note).split('\n').find(l => l.trim() !== '') ?? '').trim().slice(0, 40)
    await update($, viewRef, (v): View => ({ ...viewOf(v), chat: note.sessionId || FROM_FILES, notebook: '', status: '', tag: '', project: '', color: '', query: key }))
    await update($, expandedRef, ids => [...new Set([...(ids ?? []), note.id])])
  } else {
    await update($, viewRef, v => ({ ...viewOf(v), chat: HERE, query: '' }))
  }
  await $.ui.open({ id: PANE, title: TITLE, focus: true })
}

async function loadLabels($: EngineInterface) {
  labelCache = [...BUILTIN_LABELS, ...asLabels(await $.store.get(STORE_LABELS))]
  const { value: drawn } = await $.state.get(labelsRef)
  if (JSON.stringify(drawn) !== JSON.stringify(labelCache)) await $.state.set(labelsRef, labelCache)
  return labelCache
}

/** Makes a label from "🚀 Shipped" or "shipped" (icon 🏷), or finds the one by that name. */
async function addLabel($: EngineInterface, raw: string) {
  const text = raw.trim().slice(0, 40)
  const head = EMOJI_HEAD.exec(text)
  const icon = head?.[1] ?? '🏷'
  const name = (head ? text.slice(head[0].length) : text).trim()
  if (name === '') return undefined
  const labels = await loadLabels($)
  const existing = findLabel(name, labels)
  if (existing) return existing
  const base = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'label'
  let id = base
  for (let i = 2; labels.some(l => l.id === id); i++) id = `${base}-${i}`
  const label: Label = { id, name, icon }
  await $.store.set(STORE_LABELS, [...asLabels(await $.store.get(STORE_LABELS)), label])
  await loadLabels($)
  return label
}

async function loadChats($: EngineInterface) {
  const chats = asChats(await $.store.get(STORE_CHATS))
  const { value: drawn } = await $.state.get(chatsRef)
  if (JSON.stringify(drawn) !== JSON.stringify(chats)) await $.state.set(chatsRef, chats)
  return chats
}

async function nameChat($: EngineInterface, sessionId: string, title: string, isOnlyIfNew = false) {
  const name = title.trim().slice(0, 80)
  if (name === '' || sessionId === '') return
  const chats = asChats(await $.store.get(STORE_CHATS))
  if (isOnlyIfNew && chats[sessionId]) return
  chats[sessionId] = { at: chats[sessionId]?.at ?? new Date().toISOString(), title: name, source: isOnlyIfNew ? 'prompt' : 'user' }
  await $.store.set(STORE_CHATS, chats)
  await loadChats($)
}

/** The last name the app gave a chat, from its transcript; '' when it has none. */
async function appTitleOf($: EngineInterface, path: string) {
  const { exitCode, stdout } = await $.process.run(['grep', '-o', '"customTitle":"[^"]*"', path], { timeoutMs: 5_000 })
  if (exitCode !== 0) return ''
  const last = (stdout ?? '').trim().split('\n').pop() ?? ''
  try {
    const title = (JSON.parse(`{${last}}`) as { customTitle?: unknown }).customTitle
    return typeof title === 'string' ? title.replace(/\s+/g, ' ').trim().slice(0, 80) : ''
  } catch {
    return ''
  }
}

let lastTitleSync = 0

/** A chat's transcript, found by its id in any project's folder. */
async function transcriptOf($: EngineInterface, projects: string, id: string) {
  if (!/^[\w-]+$/.test(id)) return ''
  const { exitCode, stdout } = await $.process.run(['find', projects, '-maxdepth', '2', '-name', `${id}.jsonl`], { timeoutMs: 5_000 })
  return exitCode === 0 ? ((stdout ?? '').trim().split('\n')[0] ?? '') : ''
}

/** Name each chat that has notes as the app names it in its sidebar, unless the person named it here. */
async function syncChatTitles($: EngineInterface) {
  if (Date.now() - lastTitleSync < 60_000) return
  lastTitleSync = Date.now()
  try {
    const list = asNotes(await $.store.get(STORE_NOTES))
    const info = await $.session.info()
    const here = await $.session.id()
    const cut = info.transcriptPath.lastIndexOf('/projects/')
    const projects = cut >= 0 ? info.transcriptPath.slice(0, cut + '/projects'.length) : ''
    const chats = asChats(await $.store.get(STORE_CHATS))
    let isChanged = false
    for (const id of new Set(list.map(n => n.sessionId ?? '').filter(Boolean))) {
      if (chats[id]?.source === 'user') continue
      const path = id === here ? info.transcriptPath : projects ? await transcriptOf($, projects, id) : ''
      if (!path) continue
      const title = await appTitleOf($, path)
      if (title === '' || title === chats[id]?.title) continue
      chats[id] = { at: chats[id]?.at ?? new Date().toISOString(), title, source: 'app' }
      isChanged = true
    }
    if (isChanged) {
      await $.store.set(STORE_CHATS, chats)
      await loadChats($)
    }
  } catch {
    // names are a nicety
  }
}

async function addNotebook($: EngineInterface, raw: string) {
  const name = raw.trim().slice(0, 40)
  if (name === '') return undefined
  const names = await loadNotebooks($)
  const existing = names.find(n => n.toLowerCase() === name.toLowerCase())
  if (existing) return existing
  const next = [...names, name]
  await $.store.set(STORE_NOTEBOOKS, next)
  await $.state.set(notebooksRef, next)
  return name
}

async function syncFromStore($: EngineInterface) {
  const list = asNotes(await $.store.get(STORE_NOTES))
  await update($, notes, () => list)
  await loadNotebooks($)
  showStatus($, list)
  return list
}

async function mdDir($: EngineInterface) {
  return `${(await $.env.get('HOME')) ?? '.'}/${MD_DIR}`
}

async function bookNames($: EngineInterface, list: Note[]) {
  return [...new Set([...((await $.state.get(notebooksRef)).value ?? DEFAULT_NOTEBOOKS), ...list.map(notebookOf)])]
}

async function writeMarkdown($: EngineInterface, list: Note[]) {
  try {
    const dir = await mdDir($)
    await Promise.all(
      (await bookNames($, list)).map(async name => {
        const inBook = list.filter(n => notebookOf(n) === name)
        const path = `${dir}/${safeFile(name)}.md`
        // Don't litter the folder with empty notebooks; empty one that had notes.
        if (inBook.length === 0 && !(await $.fs.exists(path))) return
        await $.fs.write(path, notebookMarkdown(name, inBook))
      }),
    )
  } catch (err) {
    $.ui.toast(`Notes saved, but the Markdown files could not be written: ${String(err)}`)
  }
}

/**
 * Takes in edits made to the notebook files outside Claude: changed titles and
 * text, new "## " sections, deleted sections, sections moved between files.
 * A file that reads exactly as the mod wrote it is skipped.
 */
async function pullFileEdits($: EngineInterface) {
  if (isPulling) return 0
  isPulling = true
  try {
    const now = Date.now()
    const lock = await $.store.get(STORE_SYNC_LOCK, { isVersioned: true })
    if (typeof lock.value === 'number' && now - lock.value < 15_000) return 0
    const claim = await $.store.set(STORE_SYNC_LOCK, now, { ifVersion: lock.version })
    if (!claim.isSet) return 0
    try {
      return await pullUnderLock($)
    } finally {
      await $.store.set(STORE_SYNC_LOCK, 0)
    }
  } catch {
    return 0
  } finally {
    isPulling = false
  }
}

async function pullUnderLock($: EngineInterface) {
  const dir = await mdDir($)
  let entries: { name: string; kind: string }[]
  try {
    entries = await $.fs.list(dir)
  } catch {
    return 0
  }
  const list = asNotes(await $.store.get(STORE_NOTES))
  const books = await bookNames($, list)
  const seen = new Map<string, { p: Parsed; notebook: string }>()
  const fresh: { p: Parsed; notebook: string }[] = []
  const editedBooks = new Set<string>()
  let hasStale = false

  for (const entry of entries) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.md') || entry.name.startsWith('_')) continue
    const base = entry.name.slice(0, -3)
    const notebook = books.find(b => safeFile(b) === base) ?? base
    const text = await $.fs.read(`${dir}/${entry.name}`)
    const inBook = list.filter(n => notebookOf(n) === notebook)
    if (text === notebookMarkdown(notebook, inBook)) continue
    // A notebook that has notes but whose file holds none of their markers was
    // written by an older version, or emptied by mistake: it gets rewritten,
    // never read as "every note deleted, every section new".
    if (inBook.length > 0 && !text.includes('<!-- note:')) {
      hasStale = true
      continue
    }
    const parsed = parseNotebook(text)
    if (parsed.length === 0) continue
    editedBooks.add(notebook)
    for (const p of parsed) {
      if (p.id && list.some(n => n.id === p.id)) seen.set(p.id, { p, notebook })
      else if (p.content || p.title) fresh.push({ p, notebook })
    }
  }
  if (editedBooks.size === 0) {
    if (hasStale) await writeMarkdown($, list)
    return 0
  }

  let changes = 0
  let removed: Note[] = []
  await commit($, all => {
    const kept: Note[] = []
    removed = []
    for (const n of all) {
      const hit = seen.get(n.id)
      if (hit) {
        const next = applyParsed(n, hit.p, hit.notebook)
        if (next.updatedAt !== n.updatedAt) changes++
        kept.push(next)
      } else if (editedBooks.has(notebookOf(n))) {
        removed.push(n)
      } else {
        kept.push(n)
      }
    }
    const added = fresh.map(({ p, notebook }): Note => ({
      id: newId(),
      text: p.content || p.title,
      ...(p.content && p.title ? { title: p.title } : {}),
      notebook,
      kind: 'manual',
      at: new Date().toISOString(),
    }))
    changes += removed.length + added.length
    return [...kept, ...added]
  })
  for (const name of editedBooks) if (!books.includes(name)) await addNotebook($, name)
  if (removed.length > 0) {
    await $.state.set(undoRef, {
      label: `${removed.length} note${removed.length === 1 ? '' : 's'} removed in the Markdown files`,
      notes: removed,
    })
  }
  if (changes > 0) $.ui.toast(`Synced ${changes} change${changes === 1 ? '' : 's'} from your Markdown files`)
  return changes
}

// ============================================================================
// Export, backup, restore
// ============================================================================

const yaml = (v: unknown) => JSON.stringify(v)

async function exportNotes($: EngineInterface) {
  const list = asNotes(await $.store.get(STORE_NOTES))
  const dir = `${await mdDir($)}/Export ${fileStamp()}`
  const used = new Set<string>()
  for (const n of ordered(list)) {
    const tags = tagsOf(n)
    const front = [
      '---',
      `title: ${yaml(n.title ?? (n.text.split('\n')[0] ?? '').slice(0, 80))}`,
      `created: ${yaml(n.at)}`,
      ...(n.updatedAt ? [`updated: ${yaml(n.updatedAt)}`] : []),
      `notebook: ${yaml(notebookOf(n))}`,
      `tags: ${yaml(tags)}`,
      ...(labelOf(n) ? [`status: ${yaml(labelOf(n)?.name ?? '')}`] : []),
      `kind: ${yaml(n.kind ?? 'text')}`,
      ...(n.cwd ? [`project: ${yaml(folderName(n.cwd))}`] : []),
      ...(n.pinned ? ['pinned: true'] : []),
      ...(n.remember ? ['remembered: true'] : []),
      ...(n.color ? [`color: ${yaml(n.color)}`] : []),
      `id: ${yaml(n.id)}`,
      '---',
      '',
    ]
    const name = safeFile(`${stamp(n.at).slice(0, 10)} ${n.title ?? (n.text.split('\n')[0] ?? 'note')}`.slice(0, 70))
    let file = `${dir}/${safeFile(notebookOf(n))}/${name}.md`
    if (used.has(file)) file = `${dir}/${safeFile(notebookOf(n))}/${name} ${n.id.slice(-4)}.md`
    used.add(file)
    await $.fs.write(file, [...front, ...(n.title ? [`# ${n.title}`, ''] : []), contentOf(n), ''].join('\n'))
  }
  return { dir, count: list.length }
}

async function backup($: EngineInterface, isAuto = false) {
  const list = asNotes(await $.store.get(STORE_NOTES))
  const dir = `${await mdDir($)}/Backups`
  const path = `${dir}/notes-${fileStamp().replace(' ', '-')}${isAuto ? '-auto' : ''}.json`
  const books = await bookNames($, list)
  await $.fs.write(
    path,
    JSON.stringify(
      {
        format: 'clipnote-backup',
        version: 1,
        savedAt: new Date().toISOString(),
        notebooks: books,
        labels: asLabels(await $.store.get(STORE_LABELS)),
        chats: asChats(await $.store.get(STORE_CHATS)),
        notes: list,
      },
      null,
      2,
    ),
  )
  if (isAuto) {
    // Keep the newest automatic backups only; backups you made yourself stay.
    try {
      const autos = (await $.fs.list(dir)).filter(e => e.kind === 'file' && /^notes-.*-auto\.json$/.test(e.name)).map(e => e.name).sort()
      for (const old of autos.slice(0, Math.max(0, autos.length - BACKUPS_KEPT))) await $.fs.remove(`${dir}/${old}`)
    } catch {
      // pruning is best effort
    }
  }
  return { path, count: list.length }
}

async function autoBackup($: EngineInterface) {
  const last = await $.store.get(STORE_LAST_BACKUP)
  const lastMs = typeof last === 'string' ? new Date(last).getTime() : 0
  if (Date.now() - lastMs < BACKUP_EVERY_MS) return
  if (asNotes(await $.store.get(STORE_NOTES)).length === 0) return
  await $.store.set(STORE_LAST_BACKUP, new Date().toISOString())
  try {
    await backup($, true)
  } catch {
    // the next session tries again tomorrow
  }
}

async function newestJsonIn($: EngineInterface, dir: string) {
  try {
    const names = (await $.fs.list(dir)).filter(e => e.kind === 'file' && e.name.endsWith('.json')).map(e => e.name).sort()
    const last = names[names.length - 1]
    return last ? `${dir}/${last}` : undefined
  } catch {
    return undefined
  }
}

/** The newest backup: Clipnote's own, else one left by the mod under its old name. */
async function latestBackup($: EngineInterface) {
  const home = (await $.env.get('HOME')) ?? '.'
  return (await newestJsonIn($, `${home}/${MD_DIR}/Backups`)) ?? (await newestJsonIn($, `${home}/${LEGACY_MD_DIR}/Backups`))
}

/** The newest backup and how many notes it holds, for the welcome screen. */
async function backupInfo($: EngineInterface) {
  const path = await latestBackup($)
  if (!path) return undefined
  try {
    const data = JSON.parse(await $.fs.read(path)) as { notes?: unknown }
    const count = asNotes(data.notes).length
    return count > 0 ? { path, count } : undefined
  } catch {
    return undefined
  }
}

async function restoreLatest($: EngineInterface) {
  const path = await latestBackup($)
  if (!path) {
    $.ui.toast('No backup found yet')
    return
  }
  try {
    const { added, total } = await restore($, path)
    $.ui.toast(added === 0 ? `Nothing to restore: all ${total} notes are here` : `Restored ${added} notes`)
  } catch (err) {
    $.ui.toast(`Restore failed: ${String(err)}`)
  }
}

/** A few notes that show what a note can be: pinned, colored, code, tags, a link. */
async function addExamples($: EngineInterface) {
  const where_ = await where($)
  const at = Date.now()
  const stampAt = (minutesAgo: number) => new Date(at - minutesAgo * 60_000).toISOString()
  const examples: Note[] = [
    {
      id: newId(), at: stampAt(1), kind: 'text', notebook: 'Work', pinned: true, color: 'yellow',
      title: 'Release checklist',
      text: `Flag on for 5% → watch errors for a day → 50% → 100%. Keep the old path a week.\n\n#deploy #${EXAMPLE_TAG}`,
      comment: 'Pinned and colored: it stays on top. Try **⋯ More** on this card.',
    },
    {
      id: newId(), at: stampAt(2), kind: 'code', notebook: 'Learning', color: 'blue',
      title: 'Retry a charge safely',
      text: '```ts\nawait stripe.charges.create(body, { idempotencyKey: `order-${order.id}` })\n```\n\n#stripe #' + EXAMPLE_TAG,
    },
    {
      id: newId(), at: stampAt(3), kind: 'link', notebook: 'Ideas',
      title: 'Partial indexes',
      text: `[PostgreSQL: partial indexes](https://www.postgresql.org/docs/current/indexes-partial.html): index only the rows you query.\n\n#postgres #${EXAMPLE_TAG}`,
    },
    {
      id: newId(), at: stampAt(4), kind: 'manual', notebook: 'Inbox',
      title: 'How notes come back from files',
      text: `Open the notebook files in the notes folder, edit a title or text, and it shows up here within 10 seconds. A new "## Heading" section becomes a new note.\n\n#${EXAMPLE_TAG}`,
    },
  ].map(n => ({ ...n, sessionId: where_.sessionId, ...(where_.cwd ? { cwd: where_.cwd } : {}) }) as Note)
  await changeNotes($, list => [...list, ...examples])
  $.ui.toast(`Added ${examples.length} example notes, tagged #${EXAMPLE_TAG}`)
}

async function removeExamples($: EngineInterface, list: Note[]) {
  const ids = new Set(list.filter(n => tagsOf(n).includes(EXAMPLE_TAG)).map(n => n.id))
  if (ids.size > 0) await deleteNotes($, ids, `${ids.size} example notes removed`)
}

async function openFolder($: EngineInterface) {
  const dir = await mdDir($)
  const { platform } = await $.session.info()
  const argv = platform === 'macos' ? ['open', dir] : platform === 'windows' ? ['explorer', dir] : ['xdg-open', dir]
  try {
    const { exitCode } = await $.process.run(argv, { timeoutMs: 10_000 })
    if (exitCode !== 0) $.ui.toast(`The folder appears with your first note: ${dir}`)
  } catch {
    $.ui.toast(`Notes folder: ${dir}`)
  }
}

/** Adds the backup's notes that are missing here; touches none that exist. */
async function restore($: EngineInterface, path: string) {
  const data = JSON.parse(await $.fs.read(path)) as { format?: string; notes?: unknown; notebooks?: unknown; labels?: unknown; chats?: unknown }
  if (data.format !== 'clipnote-backup' && data.format !== 'chat-notes-backup') throw new Error('not a Clipnote backup file')
  const incoming = asNotes(data.notes)
  let added = 0
  await changeNotes($, all => {
    const have = new Set(all.map(n => n.id))
    const missing = incoming.filter(n => !have.has(n.id))
    added = missing.length
    return [...all, ...missing]
  })
  for (const name of asNames(data.notebooks)) await addNotebook($, name)
  const labels = asLabels(data.labels)
  if (labels.length > 0) {
    const mine = asLabels(await $.store.get(STORE_LABELS))
    await $.store.set(STORE_LABELS, [...mine, ...labels.filter(l => !mine.some(m => m.id === l.id) && !BUILTIN_LABELS.some(b => b.id === l.id))])
    await loadLabels($)
  }
  const chats = asChats(data.chats)
  if (Object.keys(chats).length > 0) {
    await $.store.set(STORE_CHATS, { ...chats, ...asChats(await $.store.get(STORE_CHATS)) })
    await loadChats($)
  }
  // Restored notes come from other chats: show them all.
  if (added > 0) await update($, viewRef, v => ({ ...viewOf(v), chat: '' }))
  return { added, total: incoming.length }
}

// ============================================================================
// Adding, editing, deleting
// ============================================================================

type Draft = {
  text: string
  kind: NoteKind
  comment?: string
  title?: string
  notebook?: string
  rowId?: string
  pinned?: boolean
  remember?: boolean
  status?: string
  tags?: string[]
}

async function where($: EngineInterface) {
  const [sessionId, hostSessionId, cwd] = await Promise.all([
    $.session.id(),
    $.env.get('CLAUDE_CODE_HOST_SESSION_ID'),
    $.session.cwd(),
  ])
  return {
    sessionId,
    cwd,
    ...(hostSessionId && DESKTOP_SESSION.test(hostSessionId) ? { hostSessionId } : {}),
  }
}

async function currentNotebook($: EngineInterface) {
  const { value: view = DEFAULT_VIEW } = await $.state.get(viewRef)
  return view.notebook || INBOX
}

async function addNote($: EngineInterface, draft: Draft, options: { isQuiet?: boolean } = {}) {
  const text = draft.text.trim()
  if (text === '') return undefined
  const note: Note = {
    id: newId(),
    text,
    kind: draft.kind,
    notebook: draft.notebook || (await currentNotebook($)),
    at: new Date().toISOString(),
    ...(await where($)),
  }
  if (draft.comment?.trim()) note.comment = draft.comment.trim()
  if (draft.title?.trim()) note.title = draft.title.trim()
  if (draft.rowId) note.rowId = draft.rowId
  if (draft.pinned) note.pinned = true
  if (draft.remember) note.remember = true
  if (draft.status) note.status = draft.status
  if (draft.tags && draft.tags.length > 0) note.tags = draft.tags
  await changeNotes($, list => [...list, note])
  await $.state.set(undoRef, null)
  if (!options.isQuiet) {
    $.ui.toast(`Added to ${note.notebook}`)
    await update($, viewRef, (v): View => {
      const view = viewOf(v)
      return view.chat === '' && view.query.trim() === '' ? { ...view, chat: HERE } : view
    })
    void $.ui.open({ id: PANE, title: TITLE })
  }
  if (!note.title) void autoTitle($, note.id)
  return note
}

async function deleteNotes($: EngineInterface, ids: Set<string>, label: string) {
  let taken: Note[] = []
  await changeNotes($, all => {
    taken = all.filter(n => ids.has(n.id))
    return all.filter(n => !ids.has(n.id))
  })
  if (taken.length > 0) await $.state.set(undoRef, { label, notes: taken })
  await $.state.set(menuRef, '')
}

async function undoLast($: EngineInterface) {
  const { value: undo } = await $.state.get(undoRef)
  if (!undo) return
  await changeNotes($, all => {
    const have = new Set(all.map(n => n.id))
    return [...all, ...undo.notes.filter(n => !have.has(n.id))]
  })
  await $.state.set(undoRef, null)
  $.ui.toast(undo.notes.length === 1 ? 'Note restored' : `${undo.notes.length} notes restored`)
}

const patchNote = ($: EngineInterface, id: string, patch: (n: Note) => Note) =>
  changeNotes($, all => all.map(n => (n.id === id ? patch(n) : n)))

/** Turns "remember in every chat" on or off; on tells this chat at once too. */
async function toggleRemember($: EngineInterface, note: Note) {
  const on = !note.remember
  await patchNote($, note.id, n => {
    const next = { ...n }
    if (on) next.remember = true
    else delete next.remember
    return next
  })
  if (on) {
    try {
      await $.session.append({
        message: {
          type: 'user',
          content: [{
            type: 'text',
            text: `The person saved this note and asked you to keep it in mind in this and every future conversation:\n\n<note title="${(note.title ?? '').replace(/"/g, "'")}">\n${plainOf(note)}\n</note>`,
          }],
        },
      })
    } catch {
      // the next chat gets it from the system prompt anyway
    }
  }
  $.ui.toast(on ? '🧠 Claude will keep this note in mind in every chat' : 'No longer sent to new chats')
}

// ---------- the composer card ----------

async function openComposer($: EngineInterface, composer: Composer) {
  await $.state.set(composerRef, composer)
  await $.ui.open({ id: PANE, title: TITLE, focus: true })
}

async function composeNew($: EngineInterface, draft: Partial<Draft> & { kind: NoteKind }) {
  await openComposer($, {
    mode: 'new',
    text: draft.text ?? '',
    comment: '',
    title: draft.title ?? '',
    notebook: draft.notebook || (await currentNotebook($)),
    kind: draft.kind,
    ...(draft.rowId ? { rowId: draft.rowId } : {}),
  })
}

async function composeEdit($: EngineInterface, note: Note) {
  await $.state.set(menuRef, '')
  await openComposer($, {
    mode: 'edit',
    id: note.id,
    text: note.text,
    comment: note.comment ?? '',
    title: note.title ?? '',
    notebook: notebookOf(note),
    kind: note.kind ?? 'text',
    status: note.status ?? '',
  })
}

const editComposer = ($: EngineInterface, patch: Partial<Composer>) =>
  update($, composerRef, c => (c ? { ...c, ...patch } : null))

async function saveComposer($: EngineInterface) {
  const { value: c } = await $.state.get(composerRef)
  if (!c) return
  if (c.text.trim() === '' && c.comment.trim() === '') {
    $.ui.toast('Write something first')
    return
  }
  if (c.mode === 'edit' && c.id) {
    await patchNote($, c.id, n => {
      const next: Note = { ...n, text: c.text.trim() || n.text, notebook: c.notebook, updatedAt: new Date().toISOString() }
      if (c.status) next.status = c.status
      else delete next.status
      if (c.comment.trim()) next.comment = c.comment.trim()
      else delete next.comment
      if (c.title.trim()) next.title = c.title.trim()
      else delete next.title
      return next
    })
    $.ui.toast('Note updated')
  } else {
    // Written from scratch: the typed text is the note itself.
    const text = c.text.trim() || c.comment.trim()
    const comment = c.text.trim() ? c.comment : ''
    await addNote($, { text, comment, title: c.title, notebook: c.notebook, kind: c.kind, ...(c.rowId ? { rowId: c.rowId } : {}), ...(c.status ? { status: c.status } : {}) })
  }
  await $.state.set(composerRef, null)
}

// ============================================================================
// Claude's help: titles, summaries, answers
// ============================================================================

async function autoTitle($: EngineInterface, id: string, force = false) {
  const note = (await read($, notes)).find(n => n.id === id)
  if (!note || (note.title && !force)) return
  const body = [note.comment, note.text].filter(Boolean).join('\n\n').trim()
  if (!force && body.length < 120) return // short notes read fine as they are
  try {
    const r = await $.model.complete({
      model: TITLE_MODEL,
      maxTokens: 40,
      system: 'You write short titles for saved notes.',
      prompt: `Write a title of at most 7 words for the note below, in the same language as the note. Reply with the title only: no quotes, no trailing punctuation.\n\n<note>\n${body.slice(0, 4000)}\n</note>`,
    })
    if (!r.isAnswered) {
      if (force) $.ui.toast('Claude could not write a title just now')
      return
    }
    const title = (r.text.trim().split('\n')[0] ?? '').replace(/^["'#*\s]+|["'*.\s]+$/g, '').slice(0, 80)
    if (title) await patchNote($, id, n => (force || !n.title ? { ...n, title } : n))
  } catch {
    if (force) $.ui.toast('Claude could not write a title just now')
  }
}

async function summarize($: EngineInterface, list: Note[], view: View) {
  if (list.length === 0) return
  const { value: busy = '' } = await $.state.get(busyRef)
  if (busy) return
  const label = view.status && !view.status.startsWith('__') ? labelCache.find(l => l.id === view.status)?.name : undefined
  const scope = view.tag ? `#${view.tag}` : label ?? (view.notebook || view.project || (view.chat === HERE ? 'this chat' : 'all notebooks'))
  await $.state.set(busyRef, `Summarizing ${list.length} note${list.length === 1 ? '' : 's'} from ${scope}…`)
  try {
    const blocks = forModel(ordered(list), 60_000)
    const r = await $.model.complete({
      model: SMART_MODEL,
      maxTokens: 1500,
      system: 'You turn a person\'s saved notes into a clear, short digest they can act on.',
      prompt: `Summarize these ${blocks.length} saved notes in Markdown, in the same language the notes mostly use. Start with 2-3 sentences on what they are about, then "Key points" as bullets, then "To do" as a checklist if any note implies work. Keep it under 300 words. Reply with the summary only.\n\n<notes>\n${blocks.join('\n\n')}\n</notes>`,
    })
    if (!r.isAnswered) {
      $.ui.toast('Claude could not summarize just now. Try again.')
      return
    }
    await addNote($, {
      text: r.text.trim(),
      kind: 'summary',
      title: `Summary · ${scope} · ${stamp(new Date().toISOString()).slice(0, 10)}`,
      notebook: view.notebook || INBOX,
    })
  } catch (err) {
    $.ui.toast(`Summary failed: ${String(err)}`)
  } finally {
    await $.state.set(busyRef, '')
  }
}

/** Answers a question from the notes alone. */
async function answerFromNotes($: EngineInterface, question: string, list: Note[]) {
  const blocks = forModel(rank(list, question), 50_000)
  if (blocks.length === 0) return { answer: 'You have no notes yet.', count: 0 }
  const r = await $.model.complete({
    model: SMART_MODEL,
    maxTokens: 1200,
    system: 'You answer questions about a person\'s saved notes, using only those notes.',
    prompt: `Answer the question below using only these saved notes. Reply in the language of the question, in short Markdown. Name the notes you used by title or date. If the notes don't hold the answer, say so plainly and say what is closest.\n\n<notes>\n${blocks.join('\n\n')}\n</notes>\n\n<question>\n${question}\n</question>`,
  })
  if (!r.isAnswered) throw new Error('Claude could not answer just now')
  return { answer: r.text.trim(), count: blocks.length }
}

async function runAsk($: EngineInterface, question: string) {
  const q = question.trim()
  if (q === '') return
  await $.state.set(askRef, { question: q, answer: '', count: 0, isBusy: true })
  try {
    const { answer, count } = await answerFromNotes($, q, await read($, notes))
    await $.state.set(askRef, { question: q, answer, count, isBusy: false })
  } catch (err) {
    await $.state.set(askRef, { question: q, answer: `⚠️ ${String(err)}`, count: 0, isBusy: false })
  }
}

// ============================================================================
// Open: back to where the note was taken
// ============================================================================

async function openNote($: EngineInterface, note: Note, surface: RenderSurface) {
  if (note.sessionId === (await $.session.id())) {
    if (!note.rowId) {
      $.ui.toast('This note is from this chat (its exact message was not recorded)')
      return
    }
    try {
      const moved = await $.ui.scroll({ to: { requestId: note.rowId }, block: 'center' })
      $.ui.toast(moved.deny ? 'That message is no longer on screen in this chat' : 'Jumped to the message')
    } catch {
      $.ui.toast('Could not scroll to that message')
    }
    return
  }

  if (surface === 'terminal' && note.sessionId) {
    try {
      const loaded = await $.session.load({ id: note.sessionId })
      if (loaded.skip) $.ui.toast(`Could not open that chat: ${loaded.skip}`)
    } catch (err) {
      $.ui.toast(`Could not open that chat: ${String(err)}`)
    }
    return
  }

  if (note.hostSessionId && DESKTOP_SESSION.test(note.hostSessionId)) {
    const url = `claude://code/continue?session=${note.hostSessionId}`
    const { platform } = await $.session.info()
    const argv =
      platform === 'macos' ? ['open', url]
        : platform === 'windows' ? ['cmd', '/c', 'start', '', url]
          : ['xdg-open', url]
    try {
      const { exitCode } = await $.process.run(argv, { timeoutMs: 10_000 })
      $.ui.toast(exitCode === 0 ? 'Opening the chat this note came from' : 'Could not open that chat')
    } catch (err) {
      $.ui.toast(`Could not open that chat: ${String(err)}`)
    }
    return
  }

  if (note.kind === 'link') {
    const href = /\]\((\S+?)\)/.exec(note.text)?.[1]
    if (href) {
      $.ui.toast(`Link: ${href}`)
      return
    }
  }
  $.ui.toast(`This note has no chat to go back to${note.cwd ? ` (it came from ${folderName(note.cwd)})` : ''}`)
}

// ============================================================================
// Hooks
// ============================================================================

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    lastTitleSync = 0
    await $.command.register({
      name: 'note',
      description: 'Add a note: /note [@Notebook] [+todo] [!] text — #tags work; no text saves your selection',
    })
    await $.command.register({ name: 'notes', description: 'Open the Clipnote pane' })
    await $.command.register({ name: 'notes-ask', description: 'Ask a question your saved notes can answer' })
    await $.command.register({ name: 'notes-export', description: 'Export notes as Markdown with front matter (Obsidian, Notion)' })
    await $.command.register({ name: 'notes-backup', description: 'Save a JSON backup of all notes' })
    await $.command.register({ name: 'notes-restore', description: 'Restore notes from a backup: /notes-restore [path] (latest when left out)' })

    // Claude's own tools; the pane and commands work without them.
    try {
    await $.tool.register({
      name: TOOL_SEARCH,
      title: 'Search notes',
      description:
        'Search the notes the person saved with Clipnote (text, code, replies and comments they kept from earlier chats). Use it when they ask about their notes, about something they saved, noted or decided earlier, or say "my notes". Returns the matching notes, newest first.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Words to look for; empty lists the newest notes' },
          notebook: { type: 'string', description: 'Only this notebook (e.g. Inbox, Work, Ideas, Learning)' },
          tag: { type: 'string', description: 'Only notes with this #tag, without the #' },
          label: { type: 'string', description: 'Only notes with this label: To do, In progress, Fix me, Idea, Question, Done, or one the person made' },
          limit: { type: 'number', description: 'Most notes to return, 1-50; default 15' },
        },
      },
      isReadOnly: true,
      isConcurrencySafe: true,
      isDeferred: false,
    })
    await $.tool.register({
      name: TOOL_ADD,
      title: 'Add note',
      description:
        'Save a note to the person\'s notes (Clipnote). Use it only when they ask you to save, note or remember something in their notes. Write the note in Markdown; #tags in the text become tags.',
      inputSchema: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'The note, in Markdown' },
          title: { type: 'string', description: 'A short title' },
          notebook: { type: 'string', description: 'Notebook to file it in; default Inbox' },
          remember: { type: 'boolean', description: 'True when they want it kept in mind in every future chat' },
          label: { type: 'string', description: 'A label when they name one: To do, In progress, Fix me, Idea, Question, Done, or their own' },
          tags: { type: 'array', items: { type: 'string' }, description: 'Tags, without #' },
        },
        required: ['text'],
      },
      isDeferred: false,
    })
    } catch (err) {
      $.ui.toast(`Notes: Claude's note tools could not be added (${String(err)}); the pane still works`)
    }

    await loadLabels($)
    await loadChats($)
    const list = await syncFromStore($)
    if (list.length > 0) await writeMarkdown($, list)
    void autoBackup($)
    syncTimer?.cancel()
    syncTimer = $.clock.every(SYNC_EVERY_MS, () => {
      void pullFileEdits($)
      // Labels and chat names made in another chat show up here too.
      void loadLabels($)
      void loadChats($)
    })

    return next(e)
  })

  // ---- the model's tools ----

  // A RegExp: these tools are this mod's own, so no build's tool list names them yet.
  on('tool.run', { tool: /^mcp__clipnote__search_notes$/ }, async ($, e) => {
    const input = e as unknown as { query?: string; notebook?: string; tag?: string; label?: string; limit?: number }
    const limit = Math.min(50, Math.max(1, Math.round(input.limit ?? 15)))
    let list = asNotes(await $.store.get(STORE_NOTES))
    if (input.notebook) list = list.filter(n => notebookOf(n).toLowerCase() === input.notebook?.toLowerCase())
    if (input.tag) list = list.filter(n => tagsOf(n).includes((input.tag ?? '').replace(/^#/, '').toLowerCase()))
    if (input.label) {
      const wanted = findLabel(input.label)
      list = wanted ? list.filter(n => n.status === wanted.id) : []
    }
    const query = input.query?.trim() ?? ''
    const found = query ? rankHits(list, query) : ordered(list)
    const top = found.slice(0, limit)
    const text = list.length === 0
      ? 'The person has no notes yet.'
      : top.length === 0
        ? `No notes match "${query}". The newest notes:\n\n${forModel(ordered(list).slice(0, 5), 20_000).join('\n\n')}`
        : `${top.length} of ${list.length} notes:\n\n${forModel(top, 40_000).join('\n\n')}`
    return { result: text }
  })

  on('tool.run', { tool: /^mcp__clipnote__add_note$/ }, async ($, e) => {
    const input = e as unknown as { text?: string; title?: string; notebook?: string; remember?: boolean; label?: string; tags?: unknown }
    if (!input.text?.trim()) return { result: 'Nothing saved: text is empty.' }
    const notebook = input.notebook?.trim() ? await addNotebook($, input.notebook) : undefined
    const label = input.label?.trim() ? (findLabel(input.label) ?? (await addLabel($, input.label))) : undefined
    const tags = Array.isArray(input.tags) ? cleanTags(input.tags.filter(t => typeof t === 'string').join(' ')) : []
    const note = await addNote($, {
      text: input.text,
      kind: 'manual',
      ...(input.title ? { title: input.title } : {}),
      ...(notebook ? { notebook } : {}),
      ...(input.remember ? { remember: true } : {}),
      ...(label ? { status: label.id } : {}),
      ...(tags.length > 0 ? { tags } : {}),
    })
    const text = note ? `Saved note ${note.id} in ${note.notebook}${label ? `, labeled ${label.name}` : ''}.` : 'Nothing saved.'
    return { result: text }
  })

  // ---- a chat is named after its first prompt ----

  let isChatNamed = false
  on('prompt.submit', async ($, e, next) => {
    if (!isChatNamed) {
      isChatNamed = true
      const first = (e.text ?? '').trim()
      if (first !== '' && !first.startsWith('/')) {
        try {
          await nameChat($, await $.session.id(), chatTitleOf(first), true)
        } catch {
          // a name is a nicety
        }
      }
    }
    return next(e)
  })

  // ---- remembered notes reach every new chat ----

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    const kept = ordered(asNotes(await $.store.get(STORE_NOTES)).filter(n => n.remember))
    const lines = [
      '# Saved notes',
      `The person keeps notes with Clipnote. When they ask about their notes or something they saved earlier, call mcp__${PLUGIN}__${TOOL_SEARCH}. When they ask you to save something to their notes, call mcp__${PLUGIN}__${TOOL_ADD}.`,
    ]
    if (kept.length > 0) {
      lines.push('', 'They asked you to keep these notes in mind in every conversation:', '<remembered_notes>', ...forModel(kept, REMEMBER_BUDGET), '</remembered_notes>')
    }
    return { sections: [...composed.sections, { id: `${PLUGIN}:notes`, text: lines.join('\n'), scope: 'session' }] }
  })

  // ---- commands ----

  on('command.run', { command: 'notes' }, async $ => {
    lastTitleSync = 0
    await syncChatTitles($)
    await pullFileEdits($)
    await writeMarkdown($, await syncFromStore($))
    await $.ui.open({ id: PANE, title: TITLE })
    return { text: `Notes opened. Markdown files: ${await mdDir($)}/` }
  })

  on('command.run', { command: 'note' }, async ($, e) => {
    const typed = e.args.trim()
    if (typed !== '') {
      const books = await loadNotebooks($)
      const quick = parseQuickAdd(typed, books)
      if (quick.text === '') return { text: 'Nothing to add after the notebook name.' }
      const notebook = quick.notebook && quick.isNewNotebook ? await addNotebook($, quick.notebook) : quick.notebook
      const label = quick.label ? (findLabel(quick.label) ?? (await addLabel($, quick.label))) : undefined
      const note = await addNote($, {
        text: quick.text,
        kind: 'manual',
        ...(notebook ? { notebook } : {}),
        ...(quick.pinned ? { pinned: true } : {}),
        ...(label ? { status: label.id } : {}),
      })
      return { text: `Added to ${note?.notebook ?? 'notes'}${label ? `, ${labelText(label)}` : ''}${quick.pinned ? ', pinned' : ''}.` }
    }
    const selected = await $.ui.selection()
    if (!selected?.text?.trim()) {
      return { text: 'Nothing to add. Type /note [@Notebook] [!] <text>, or select text first and run /note.' }
    }
    const note = await addNote($, { text: selected.text, kind: 'text', ...(selected.requestId ? { rowId: selected.requestId } : {}) })
    return { text: `Added to ${note?.notebook ?? 'notes'}.` }
  })

  on('command.run', { command: 'notes-ask' }, async ($, e) => {
    const q = e.args.trim()
    if (q === '') {
      await $.state.set(askRef, { question: '', answer: '', count: 0, isBusy: false })
      await $.ui.open({ id: PANE, title: TITLE, focus: true })
      return { text: 'Type your question in the Clipnote pane.' }
    }
    await $.ui.open({ id: PANE, title: TITLE })
    await runAsk($, q)
    const { value: ask } = await $.state.get(askRef)
    return { text: ask?.answer ?? 'No answer.' }
  })

  on('command.run', { command: 'notes-export' }, async $ => {
    const { dir, count } = await exportNotes($)
    return { text: `Exported ${count} notes to ${dir}/ — one Markdown file per note with front matter, ready for Obsidian (open the folder as a vault) or Notion (Import → Markdown).` }
  })

  on('command.run', { command: 'notes-backup' }, async $ => {
    const { path, count } = await backup($)
    return { text: `Backed up ${count} notes to ${path}` }
  })

  on('command.run', { command: 'notes-restore' }, async ($, e) => {
    const path = e.args.trim() || (await latestBackup($))
    if (!path) return { text: `No backup found in ${await mdDir($)}/Backups/` }
    try {
      const { added, total } = await restore($, path)
      return { text: `Restored ${added} of ${total} notes from ${path} (notes you already have were left as they are).` }
    } catch (err) {
      return { text: `Could not restore from ${path}: ${String(err)}` }
    }
  })

  // ---- capture ----

  // Remember each reply block's text as it draws, for "Save this reply".
  on('ui.render', { component: 'AssistantMessage' }, ($, e, next) => {
    if (!e.props.isSummary && e.props.text.trim()) remember(e.requestId, e.props.text)
    return next(e)
  })

  // Desktop: the right-click menu.
  on('ui.render', { component: 'ContextMenu' }, async ($, e, next) => {
    const selected = e.props.selection?.text?.trim()
    const code = e.props.code?.text?.trim()
    const link = e.props.link
    const row = e.props.row
    const reply = row?.component === 'AssistantMessage' ? replies.get(row.requestId) : undefined
    if (!selected && !code && !reply && !link) return next(e)

    const rowId = e.props.selection?.requestId ?? row?.requestId
    const ids = rowId ? { rowId } : {}
    const notebook = await currentNotebook($)
    const { Box, Button, Text } = $.ui.resolve(e)
    const linkLabel = link ? (link.text?.trim() || link.href) : ''

    // Text that is already in a note: go to where it was saved, or find it in the pane.
    const all = await read($, notes)
    const saved = selected ? noteHolding(all, selected) : code ? noteHolding(all, code) : undefined
    const here = await $.session.id()
    const { value: chats = {} } = await $.state.get(chatsRef)
    const savedIn = saved?.sessionId ? chatLabel(chats, all, saved.sessionId, here) : undefined

    return (
      <Box flexDirection="column">
        {selected ? (
          <Button key="add-note" onPress={() => addNote($, { text: selected, kind: 'text', ...ids })}>
            📝 Add to notes <Text dimColor>{notebook}</Text>
          </Button>
        ) : null}
        {selected ? (
          <Button key="add-note-comment" onPress={() => composeNew($, { text: selected, kind: 'text', ...ids })}>
            ✍️ Add to notes with comment…
          </Button>
        ) : null}
        {!selected && code ? (
          <Button key="add-code-note" onPress={() => addNote($, { text: fence(code), kind: 'code', ...ids })}>
            🧩 Save code snippet <Text dimColor>{notebook}</Text>
          </Button>
        ) : null}
        {!selected && code ? (
          <Button key="add-code-comment" onPress={() => composeNew($, { text: fence(code), kind: 'code', ...ids })}>
            ✍️ Save snippet with comment…
          </Button>
        ) : null}
        {link ? (
          <Button
            key="add-link"
            onPress={() => addNote($, { text: `[${linkLabel.replace(/[[\]]/g, '')}](${link.href})`, title: linkLabel.slice(0, 80), kind: 'link', ...ids })}
          >
            🔗 Save link to notes
          </Button>
        ) : null}
        {reply ? (
          <Button key="add-reply" onPress={() => addNote($, { text: reply, kind: 'reply', ...(row ? { rowId: row.requestId } : {}) })}>
            💬 Save this whole reply to notes
          </Button>
        ) : null}
        {saved ? (
          <Button key="open-source-chat" onPress={press => openNote($, saved, press.surface)}>
            {saved.sessionId === here ? '↗ Go to where it was saved' : '↗ Open the chat it was saved in'}
            <Text dimColor>{saved.sessionId === here ? 'this chat' : clipLine(savedIn ?? 'notes made in the files', 50)}</Text>
          </Button>
        ) : null}
        {saved ? (
          <Button key="show-in-clipnote" onPress={() => showInPane($, saved)}>
            📎 Show in Clipnote <Text dimColor>{clipLine(saved.title ?? plainOf(saved).replace(/\s+/g, ' '), 50)}</Text>
          </Button>
        ) : selected ? (
          <Button key="show-chat-notes" onPress={() => showInPane($)}>
            📎 Show this chat's notes
          </Button>
        ) : null}
      </Box>
    )
  })

  // ------------------------------------------------------------------------
  // The pane
  // ------------------------------------------------------------------------
  // The prompt footer: a button with the count that opens the pane.
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const base = await next(e)
    const list = await read($, notes)
    if (list.length === 0) return base
    const { Box, Button } = $.ui.resolve(e)
    const label = countLine(list)
    return (
      <Box flexDirection="row" gap={1} alignItems="center">
        <Button key="open-notes" label={label} plain dimColor onPress={() => $.ui.open({ id: PANE, title: TITLE, focus: true })}>
          {label}
        </Button>
        {base}
      </Box>
    )
  })

  // A double-click on a note's text opens it for editing in its card.
  on('ui.message', async ($, e) => {
    const data = e.data as { edit?: unknown } | null
    if (!e.module.endsWith('note-body.tsx') || !data || typeof data.edit !== 'string') return {}
    const note = (await read($, notes)).find(n => n.id === data.edit)
    if (note) await composeEdit($, note)
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const elements = $.ui.resolve(e)
    const { Box, Text, Button, Input, Select, Markdown } = elements
    // The desktop draws a note's text in a region that answers a double-click.
    const Client = e.surface === 'desktop' && 'Client' in elements ? elements.Client : undefined
    const list = await read($, notes)
    const { value: books = DEFAULT_NOTEBOOKS } = await $.state.get(notebooksRef)
    const { value: storedView } = await $.state.get(viewRef)
    const view = viewOf(storedView)
    const { value: labels = BUILTIN_LABELS } = await $.state.get(labelsRef)
    labelCache = labels
    const { value: chats = {} } = await $.state.get(chatsRef)
    const { value: naming = null } = await $.state.get(namingRef)
    const { value: composer = null } = await $.state.get(composerRef)
    const { value: menuFor = '' } = await $.state.get(menuRef)
    const { value: expanded = [] } = await $.state.get(expandedRef)
    const { value: undo = null } = await $.state.get(undoRef)
    const { value: busy = '' } = await $.state.get(busyRef)
    const { value: confirmClear = false } = await $.state.get(confirmRef)
    const { value: ask = null } = await $.state.get(askRef)
    const { value: isGuideOpen = false } = await $.state.get(guideRef)
    void syncChatTitles($)
    const isEmpty = list.length === 0
    const showGuide = isEmpty || isGuideOpen
    const found = isEmpty ? await backupInfo($) : undefined
    const exampleCount = list.filter(n => tagsOf(n).includes(EXAMPLE_TAG)).length
    const here = await $.session.id()
    const now = new Date()
    const isFocused = e.props.isFocused

    const setView = (patch: Partial<View>) => update($, viewRef, v => ({ ...viewOf(v), ...patch }))
    const allBooks = [...new Set([...books, ...list.map(notebookOf)])]
    const chatIds: string[] = []
    for (const n of ordered(list)) if (n.sessionId && !chatIds.includes(n.sessionId)) chatIds.push(n.sessionId)
    const chatName = (id: string) => chatLabel(chats, list, id, here)
    const isHome = view.chat === ''
    const chatOf = view.chat === HERE ? here : view.chat !== FROM_FILES && view.chat !== ALL ? view.chat : ''
    // The notes of the chat on screen, before the other filters.
    const inView = (n: Note) => matches(n, { ...DEFAULT_VIEW, chat: view.chat }, here)
    const scoped = list.filter(inView)
    const shown = ordered(list).filter(n => matches(n, view, here))
    const countWhere = (test: (n: Note) => boolean) => scoped.filter(test).length
    const filterKeys = ['query', 'notebook', 'status', 'tag', 'project', 'color'] as const
    const hasFilters = filterKeys.some(k => (k === 'query' ? view.query.trim() : view[k]) !== '')
    const groupBy: View['groupBy'] = isHome ? 'chat' : view.groupBy === 'chat' && view.chat !== ALL ? 'day' : view.groupBy
    const clearFilters = () => setView({ query: '', notebook: '', status: '', tag: '', project: '', color: '' })

    // ---- top bar: search, add, four chips ----

    const searchRow = (
      <Box flexDirection="row" gap={1} alignItems="center">
        <Button key="new-note" variant="primary" onPress={() => composeNew($, { kind: 'manual' })}>＋</Button>
        <Box flexGrow={1} flexDirection="column">
          <Input
            key="search"
            placeholder={isHome ? 'Search all notes, #tags, projects' : view.chat === ALL ? 'Search every note' : 'Search this chat’s notes'}
            value={view.query}
            submitLabel="⌕"
            onInput={query => void setView({ query })}
            onSubmit={query => void setView({ query })}
          />
        </Box>
      </Box>
    )

    const labelValue = view.status || (view.color ? `color:${view.color}` : ALL)
    const deleteLabel = isHome && !hasFilters ? `✕ Delete all ${list.length} notes…` : `✕ Delete these ${shown.length} notes…`
    const chips = (
      <Box flexDirection="row" gap={1} flexWrap="wrap" marginTop={1}>
        <Select
          key="label-filter"
          value={labelValue}
          options={[
            { value: ALL, label: 'Label' },
            ...labels.map(l => ({ value: l.id, label: `${labelText(l)} (${countWhere(n => n.status === l.id)})` })),
            { value: NO_LABEL, label: `— No label (${countWhere(n => !n.status)})` },
            { value: ONLY_PINNED, label: `📌 Pinned (${countWhere(n => !!n.pinned)})` },
            { value: ONLY_REMEMBERED, label: `🧠 Remembered (${countWhere(n => !!n.remember)})` },
            ...COLORS.map(c => ({ value: `color:${c}`, label: `${COLOR_DOT[c]} ${c[0]?.toUpperCase()}${c.slice(1)} notes (${countWhere(n => n.color === c)})` })),
            { value: NEW_LABEL, label: '＋ New label…' },
          ]}
          onSelect={value => {
            if (value === NEW_LABEL) return void $.state.set(namingRef, { kind: 'label', target: '' })
            if (value.startsWith('color:')) {
              const c = value.slice(6)
              return void setView({ color: isColor(c) ? c : '', status: '' })
            }
            void setView({ status: value === ALL ? '' : value, color: '', scope: 'all' })
          }}
        />
        <Select
          key="notebook-filter"
          value={view.notebook || ALL}
          options={[
            { value: ALL, label: 'Notebook' },
            ...allBooks.map(b => ({ value: b, label: `${b} (${countWhere(n => notebookOf(n) === b)})` })),
            { value: NEW_NOTEBOOK, label: '＋ New notebook…' },
          ]}
          onSelect={value => {
            if (value === NEW_NOTEBOOK) {
              void openComposer($, { mode: 'new', text: '', comment: '', title: '', notebook: INBOX, kind: 'manual', isNamingNotebook: true })
              return
            }
            void setView({ notebook: value === ALL ? '' : value })
          }}
        />
        {isHome && !hasFilters ? (
          <Select
            key="sort-chats"
            value={view.sort ?? 'recent'}
            options={[
              { value: 'recent', label: 'Latest first' },
              { value: 'count', label: 'Most notes' },
              { value: 'name', label: 'A to Z' },
            ]}
            onSelect={value => void setView({ sort: value === 'count' || value === 'name' ? value : 'recent' })}
          />
        ) : (
          <Select
            key="group-by"
            value={isHome ? 'chat' : view.groupBy === 'chat' && view.chat !== ALL ? 'day' : view.groupBy}
            options={[
              ...(isHome ? [] : [{ value: 'day', label: 'By day' }]),
              ...(isHome || view.chat === ALL ? [{ value: 'chat', label: 'By chat' }] : []),
              ...(isHome ? [] : [{ value: 'label', label: 'By label' }, { value: 'notebook', label: 'By notebook' }]),
            ]}
            onSelect={value => void setView({ groupBy: value as View['groupBy'] })}
          />
        )}
        <Select
          key="more-menu"
          value="more"
          options={[
            { value: 'more', label: 'More' },
            { value: 'summarize', label: `✨ Summarize ${shown.length} note${shown.length === 1 ? '' : 's'}` },
            { value: 'ask', label: '⌕ Ask your notes' },
            { value: 'guide', label: isGuideOpen ? '? Hide the guide' : '? What Clipnote can do' },
            { value: 'folder', label: '↗ Open notes folder' },
            { value: 'export', label: '⤓ Export for Obsidian / Notion' },
            { value: 'backup', label: '⤓ Back up now' },
            { value: 'restore', label: '↺ Restore latest backup' },
            { value: 'sync', label: '⇅ Sync Markdown files now' },
            { value: 'delete', label: deleteLabel },
          ]}
          onSelect={async value => {
            if (value === 'summarize') return void summarize($, shown, view)
            if (value === 'ask') return void $.state.set(askRef, { question: '', answer: '', count: 0, isBusy: false })
            if (value === 'guide') return void $.state.set(guideRef, !isGuideOpen)
            if (value === 'folder') return void openFolder($)
            if (value === 'export') {
              const { dir, count } = await exportNotes($)
              return void $.ui.toast(`Exported ${count} notes to ${dir}`)
            }
            if (value === 'backup') {
              const { path, count } = await backup($)
              return void $.ui.toast(`Backed up ${count} notes to ${path}`)
            }
            if (value === 'restore') return void restoreLatest($)
            if (value === 'sync') {
              const n = await pullFileEdits($)
              if (n === 0) $.ui.toast('Markdown files and notes already match')
              return
            }
            if (value === 'delete') return void $.state.set(confirmRef, true)
          }}
        />
      </Box>
    )

    const activeFilters = hasFilters ? (
      <Box flexDirection="row" gap={1} alignItems="center" flexWrap="wrap" marginTop={1}>
        <Text dimColor size="caption">{shown.length} match{shown.length === 1 ? '' : 'es'}</Text>
        {view.tag ? <Button key="clear-tag" onPress={() => setView({ tag: '' })}>#{view.tag} ✕</Button> : null}
        {view.project ? <Button key="clear-project" onPress={() => setView({ project: '' })}>{view.project} ✕</Button> : null}
        <Button key="clear-filters" plain dimColor onPress={clearFilters}>✕ Clear filters</Button>
      </Box>
    ) : null

    // ---- a chat's own heading, with the way back ----

    const chatNotes = chatOf ? list.filter(n => n.sessionId === chatOf) : []
    // How many notes, which chat and project: drawn on the first section's line.
    const chatFacts = [
      `${scoped.length} note${scoped.length === 1 ? '' : 's'}`,
      chatOf === here ? 'this chat' : undefined,
      chatOf && chatNotes[0] ? folderName(chatNotes[0].cwd) : undefined,
      view.chat === ALL ? `${chatIds.length} chat${chatIds.length === 1 ? '' : 's'}` : undefined,
    ].filter(Boolean).join(' · ')
    const chatHeading = isHome ? null : (
      <Box flexDirection="column" marginTop={1}>
        <Box flexDirection="row" justifyContent="space-between" alignItems="center" flexWrap="wrap">
          <Button key="back-home" plain onPress={() => setView({ chat: '', groupBy: 'day' })}>
            ← All chats
          </Button>
          {chatOf ? (
            <Box flexDirection="row" gap={1}>
              <Button key="rename-chat" plain dimColor onPress={() => $.state.set(namingRef, { kind: 'chat', target: chatOf })}>✎ Rename</Button>
              {chatOf !== here && chatNotes[0] ? (
                <Button key="open-chat" plain dimColor onPress={press => openNote($, chatNotes[0] as Note, press.surface)}>↗ Open chat</Button>
              ) : null}
            </Box>
          ) : null}
        </Box>
        <Box marginTop={1}>
          <Text size="heading" weight="semibold" wrap="truncate-end">
            {view.chat === ALL ? 'All notes' : view.chat === FROM_FILES ? 'Written in the files' : chatName(chatOf)}
          </Text>
        </Box>
        {shown.length === 0 ? <Text dimColor size="caption">{chatFacts}</Text> : null}
      </Box>
    )

    // ---- naming a new label or a chat ----

    const namingCard = naming ? (
      <Box marginTop={1} paddingX={1} paddingY={1} borderStyle="round" borderColor="claude" flexDirection="column" gap={1}>
        <Text weight="semibold">{naming.kind === 'label' ? '🏷 New label' : '🗨 Name this chat'}</Text>
        {naming.kind === 'label' ? (
          <Text dimColor size="caption">Start with an emoji to give it an icon, e.g. 🚀 Shipped · 🔥 Urgent · 📖 Read later</Text>
        ) : null}
        <Input
          key={naming.kind === 'label' ? 'label-name' : 'chat-name'}
          placeholder={naming.kind === 'label' ? 'Label name' : 'e.g. Payments rollout'}
          value={naming.kind === 'chat' ? (chats[naming.target]?.title ?? '') : undefined}
          autoFocus
          submitLabel={naming.kind === 'label' ? 'create' : 'save'}
          onSubmit={async value => {
            if (naming.kind === 'chat') {
              await nameChat($, naming.target, value)
              await $.state.set(namingRef, null)
              return
            }
            const label = await addLabel($, value)
            if (!label) return
            await $.state.set(namingRef, null)
            if (naming.target) await patchNote($, naming.target, n => ({ ...n, status: label.id }))
            else await setView({ status: label.id, scope: 'all' })
            $.ui.toast(`Label ${labelText(label)} ready`)
          }}
        />
        <Button key="naming-cancel" plain dimColor onPress={() => $.state.set(namingRef, null)}>Cancel</Button>
      </Box>
    ) : null

    // ---- bars and cards above the list ----

    const busyBar = busy ? (
      <Box marginTop={1} paddingX={1} borderStyle="round" borderColor="claude">
        <Text color="claude">✨ {busy}</Text>
      </Box>
    ) : null

    const undoBar = undo ? (
      <Box marginTop={1} paddingX={1} borderStyle="round" borderDimColor flexDirection="row" justifyContent="space-between" alignItems="center">
        <Text>🗑 {undo.label}</Text>
        <Box flexDirection="row" gap={1}>
          <Button key="undo" variant="primary" onPress={() => undoLast($)}>Undo</Button>
          <Button key="undo-dismiss" plain dimColor onPress={() => $.state.set(undoRef, null)}>✕</Button>
        </Box>
      </Box>
    ) : null

    const askCard = ask ? (
      <Box marginTop={1} paddingX={1} paddingY={1} borderStyle="round" borderColor="suggestion" flexDirection="column" gap={1}>
        <Box flexDirection="row" justifyContent="space-between">
          <Text weight="semibold">🔎 Ask your notes</Text>
          <Button key="ask-close" plain dimColor onPress={() => $.state.set(askRef, null)}>✕</Button>
        </Box>
        <Input
          key="ask-question"
          placeholder="e.g. What did I decide about deploys?"
          autoFocus
          value={ask.question}
          submitLabel="ask"
          onInput={question => void update($, askRef, a => (a ? { ...a, question } : a ?? null))}
          onSubmit={question => runAsk($, question)}
        />
        {ask.isBusy ? <Text color="suggestion">Reading your notes…</Text> : null}
        {ask.answer ? <Markdown key="ask-answer" text={ask.answer} /> : null}
        {ask.answer && !ask.isBusy ? (
          <Box flexDirection="row" gap={1}>
            <Text dimColor size="caption">From {ask.count} note{ask.count === 1 ? '' : 's'}</Text>
            <Button
              key="ask-save"
              onPress={async () => {
                await addNote($, { text: ask.answer, kind: 'answer', title: ask.question.slice(0, 80) })
                await $.state.set(askRef, null)
              }}
            >
              Save as note
            </Button>
          </Box>
        ) : null}
      </Box>
    ) : null

    const composerCard = composer ? (
      <Box marginTop={1} paddingX={1} paddingY={1} borderStyle="round" borderColor="claude" flexDirection="column" gap={1}>
        {composer.isNamingNotebook ? (
          <Box flexDirection="column" gap={1}>
            <Text weight="semibold">📒 New notebook</Text>
            <Input
              key="notebook-name"
              placeholder="Name, e.g. Project X"
              autoFocus
              submitLabel="create"
              onSubmit={async value => {
                const name = await addNotebook($, value)
                if (!name) return
                await $.state.set(composerRef, null)
                await setView({ notebook: name })
                $.ui.toast(`Notebook “${name}” ready`)
              }}
            />
            <Button key="notebook-cancel" plain dimColor onPress={() => $.state.set(composerRef, null)}>Cancel</Button>
          </Box>
        ) : (
          <Box flexDirection="column" gap={1}>
            <Text weight="semibold">
              {composer.mode === 'edit' ? 'Edit note' : composer.text && composer.kind !== 'manual' ? 'Add with comment' : 'New note'}
            </Text>
            <Input
              key="composer-title"
              label="Title"
              placeholder="Optional — Claude writes one for long notes"
              value={composer.title}
              onInput={title => void editComposer($, { title })}
              onSubmit={() => saveComposer($)}
            />
            {composer.mode === 'new' && composer.kind !== 'manual' ? (
              <Box flexDirection="column" paddingLeft={1} borderStyle="single" borderDimColor>
                <Markdown text={clip(composer.kind === 'code' ? fence(composer.text) : composer.text)} dimColor />
              </Box>
            ) : (
              <Input
                key="composer-text"
                label={composer.mode === 'edit' ? 'Note' : undefined}
                placeholder="Write your note… (#tags work)"
                rows={5}
                autoFocus
                value={composer.text}
                onInput={text => void editComposer($, { text })}
                onSubmit={() => saveComposer($)}
              />
            )}
            {composer.kind !== 'manual' || composer.mode === 'edit' ? (
              <Input
                key="composer-comment"
                label="Comment"
                placeholder="Your thoughts on it… (#tags work)"
                rows={3}
                autoFocus={composer.mode === 'new' ? true : undefined}
                value={composer.comment}
                onInput={comment => void editComposer($, { comment })}
                onSubmit={() => saveComposer($)}
              />
            ) : null}
            <Box flexDirection="row" gap={1} alignItems="center" flexWrap="wrap">
              <Select
                key="composer-notebook"
                label="Notebook"
                value={composer.notebook}
                options={allBooks.map(b => ({ value: b, label: `📒 ${b}` }))}
                onSelect={notebook => void editComposer($, { notebook })}
              />
              <Select
                key="composer-label"
                label="Label"
                value={composer.status || NO_LABEL}
                options={[{ value: NO_LABEL, label: '— No label' }, ...labels.map(l => ({ value: l.id, label: labelText(l) }))]}
                onSelect={value => void editComposer($, { status: value === NO_LABEL ? '' : value })}
              />
              <Button key="composer-save" variant="primary" onPress={() => saveComposer($)}>
                {composer.mode === 'edit' ? 'Save changes' : 'Save note'}
              </Button>
              <Button key="composer-cancel" plain dimColor onPress={() => $.state.set(composerRef, null)}>Cancel</Button>
            </Box>
          </Box>
        )}
      </Box>
    ) : null

    // ---- one note ----

    const card = (note: Note) => {
      const id = note.id
      const tags = tagsOf(note)
      const body = bodyOf(note)
      const long = isLong(body)
      const open = expanded.includes(id)
      const isMenu = menuFor === id
      const meta = [
        notebookOf(note),
        folderName(note.cwd),
        ago(note.at, now),
        note.sessionId && groupBy !== 'chat' && view.chat === ALL ? clipLine(chatName(note.sessionId), 28) : undefined,
        note.updatedAt ? 'edited' : undefined,
      ].filter(Boolean).join(' · ')
      const ownTags = note.tags ?? []
      const isEditing = composer?.mode === 'edit' && composer.id === id
      const badges = [note.color ? COLOR_DOT[note.color] : '', note.remember ? '🧠' : ''].join('')
      const border = note.color ? COLOR_THEME[note.color] : note.pinned ? 'warning' : undefined

      return (
        <Box
          key={`card-${id}`}
          flexDirection="column"
          marginTop={1}
          paddingX={1}
          borderStyle="round"
          borderDimColor={!border}
          borderColor={border}
          hover={{ borderColor: 'claude' }}
        >
          <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap={1} marginTop={1}>
            <Box flexShrink={1}>
              <Text size="caption" dimColor wrap="truncate-end">{meta}</Text>
            </Box>
            {isEditing ? null : (
              <Box flexDirection="row" alignItems="center" gap={1}>
                {badges ? <Text size="caption">{badges}</Text> : null}
                <Button
                  key={`pin-${id}`}
                  label={note.pinned ? 'Unpin' : 'Pin'}
                  plain
                  dimColor={!note.pinned}
                  onPress={() => patchNote($, id, n => ({ ...n, pinned: !n.pinned }))}
                >
                  📌
                </Button>
                <Button key={`edit-${id}`} label="Edit" plain dimColor onPress={() => composeEdit($, note)}>✎</Button>
                <Button
                  key={`copy-${id}`}
                  label="Copy"
                  plain
                  dimColor
                  onPress={press =>
                    $.ui.copy({ text: plainOf(note), surface: press.surface })
                      .then(r => $.ui.toast(r.isCopied ? 'Copied' : 'Copy failed'))
                  }
                >
                  ⧉
                </Button>
                <Button key={`open-${id}`} label="Open the chat it came from" plain dimColor onPress={press => openNote($, note, press.surface)}>↗</Button>
              </Box>
            )}
          </Box>
          {isEditing ? <Box marginBottom={1}>{composerCard}</Box> : null}
          {!isEditing && note.title ? (
            <Markdown
              key={`title-open-${id}`}
              text={`**[${note.title.replace(/[\[\]]/g, '')}](${OPEN_LINK})**`}
              onLinkPress={(_, press) => openNote($, note, press.surface)}
            />
          ) : null}
          {isEditing ? null : note.comment ? <Markdown key={`comment-${id}`} text={note.comment} /> : null}
          {isEditing ? null : Client ? (
            <Client
              key={`body-${id}`}
              module="./note-body.tsx"
              props={{ id, text: long && !open ? clip(body) : body, isDim: !!note.comment }}
              width="100%"
            />
          ) : (
            <Markdown key={`body-${id}`} text={long && !open ? clip(body) : body} dimColor={!!note.comment} />
          )}
          {long && !isEditing ? (
            <Button
              key={`more-${id}`}
              plain
              dimColor
              onPress={() => update($, expandedRef, ids => (open ? (ids ?? []).filter(x => x !== id) : [...(ids ?? []), id]))}
            >
              {open ? '▲ Show less' : '▼ Show more'}
            </Button>
          ) : null}
          {tags.length > 0 ? (
            <Markdown
              key={`taglinks-${id}`}
              text={tags.map(t => `[#${t}](${TAG_LINK}${encodeURIComponent(t)})`).join('  ')}
              onLinkPress={link => setView({ tag: decodeURIComponent(link.href.slice(TAG_LINK.length)) })}
            />
          ) : null}
          {isEditing ? null : (
          <Box flexDirection="row" gap={1} marginTop={1} marginBottom={1} flexWrap="wrap" alignItems="center">
            <Select
              key={`label-${id}`}
              value={note.status || NO_LABEL}
              options={[
                { value: NO_LABEL, label: 'Label' },
                ...labels.map(l => ({ value: l.id, label: labelText(l) })),
                { value: NEW_LABEL, label: '＋ New label…' },
              ]}
              onSelect={value => {
                if (value === NEW_LABEL) return void $.state.set(namingRef, { kind: 'label', target: id })
                void patchNote($, id, n => {
                  const next = { ...n }
                  if (value === NO_LABEL) delete next.status
                  else next.status = value
                  return next
                })
              }}
            />
            <Select
              key={`move-${id}`}
              value={notebookOf(note)}
              options={allBooks.map(b => ({ value: b, label: b }))}
              onSelect={notebook =>
                patchNote($, id, n => ({ ...n, notebook })).then(() => $.ui.toast(`Moved to ${notebook}`))
              }
            />
            <Select
              key={`actions-${id}`}
              value="more"
              options={[
                { value: 'more', label: 'More' },
                { value: 'prompt', label: 'Use in prompt' },
                { value: 'remember', label: note.remember ? 'Stop remembering' : 'Remember in every chat' },
                { value: 'title', label: note.title ? 'New title from Claude' : 'Title from Claude' },
                { value: 'tags', label: 'Tags…' },
                ...[{ value: 'color:none', label: 'Color · none' }, ...COLORS.map(c => ({ value: `color:${c}`, label: `Color · ${COLOR_DOT[c]} ${c}` }))]
                  .filter(o => o.value !== `color:${note.color ?? 'none'}`),
                { value: 'delete', label: 'Delete' },
              ]}
              onSelect={async value => {
                if (value === 'edit') return void composeEdit($, note)
                if (value === 'pin') return void patchNote($, id, n => ({ ...n, pinned: !n.pinned }))
                if (value === 'prompt') return void $.prompt.fill({ text: `${quote(plainOf(note))}\n\n`, mode: 'insert' })
                if (value === 'remember') return void toggleRemember($, note)
                if (value === 'title') {
                  $.ui.toast('Claude is writing a title…')
                  return void autoTitle($, id, true)
                }
                if (value === 'tags') return void $.state.set(menuRef, id)
                if (value === 'delete') return void deleteNotes($, new Set([id]), 'Note deleted')
                if (value.startsWith('color:')) {
                  const c = value.slice(6)
                  return void patchNote($, id, n => {
                    const next = { ...n }
                    if (isColor(c)) next.color = c
                    else delete next.color
                    return next
                  })
                }
              }}
            />
          </Box>
          )}
          {isMenu ? (
            <Box flexDirection="column" gap={1} marginBottom={1}>
              <Box flexDirection="row" gap={1} alignItems="center">
                <Box flexGrow={1} flexDirection="column">
                  <Input
                    key={`tags-${id}`}
                    placeholder="Add tags, e.g. bug api urgent"
                    autoFocus
                    submitLabel="＋"
                    onSubmit={async value => {
                      const added = cleanTags(value)
                      if (added.length === 0) return
                      await patchNote($, id, n => ({ ...n, tags: [...new Set([...(n.tags ?? []), ...added])] }))
                      $.ui.toast(`Tagged ${added.map(t => `#${t}`).join(' ')}`)
                    }}
                  />
                </Box>
                <Button key={`menu-${id}`} plain dimColor onPress={() => $.state.set(menuRef, '')}>Done</Button>
              </Box>
              {ownTags.length > 0 ? (
                <Box flexDirection="row" gap={1} flexWrap="wrap">
                  {ownTags.map(t => (
                    <Button
                      key={`untag-${id}-${t}`}
                      onPress={() => patchNote($, id, n => ({ ...n, tags: (n.tags ?? []).filter(x => x !== t) }))}
                    >
                      #{t} ✕
                    </Button>
                  ))}
                </Box>
              ) : null}
            </Box>
          ) : null}
        </Box>
      )
    }

    // By day (pinned first), or by chat, label or notebook.
    type Section = { key: string; name: string; items: Note[]; chat?: string }
    const sections: Section[] = []
    if (groupBy === 'day') {
      for (const n of shown) {
        const name = n.pinned ? 'Pinned' : groupOf(n.at, now)
        const last = sections[sections.length - 1]
        if (last?.name === name) last.items.push(n)
        else sections.push({ key: name, name, items: [n] })
      }
    } else {
      const byKey = new Map<string, Section>()
      const sectionOf = (n: Note): Omit<Section, 'items'> => {
        if (groupBy === 'chat') {
          if (!n.sessionId) return { key: FROM_FILES, name: 'Written in the files' }
          return { key: n.sessionId, name: chatName(n.sessionId), chat: n.sessionId }
        }
        if (groupBy === 'label') {
          const l = labelOf(n)
          return l ? { key: l.id, name: labelText(l) } : { key: NO_LABEL, name: 'No label' }
        }
        return { key: notebookOf(n), name: notebookOf(n) }
      }
      for (const n of shown) {
        const head = sectionOf(n)
        const found = byKey.get(head.key)
        if (found) found.items.push(n)
        else byKey.set(head.key, { ...head, items: [n] })
      }
      const order =
        groupBy === 'chat' ? [here, ...chatIds.filter(c => c !== here), FROM_FILES]
          : groupBy === 'label' ? [...labels.map(l => l.id), NO_LABEL]
            : allBooks
      sections.push(...[...byKey.values()].sort((a, b) => {
        const ia = order.indexOf(a.key)
        const ib = order.indexOf(b.key)
        return (ia < 0 ? order.length : ia) - (ib < 0 ? order.length : ib)
      }))
    }

    const feature = (key: string, heading: string, lines: string[]) => (
      <Box key={key} flexDirection="column" marginTop={1}>
        <Text weight="semibold">{heading}</Text>
        <Markdown key={`${key}-text`} text={lines.map(l => `- ${l}`).join('\n')} />
      </Box>
    )

    const guide = showGuide ? (
      <Box
        flexDirection="column"
        marginTop={1}
        paddingX={1}
        paddingY={1}
        borderStyle="round"
        {...(isEmpty ? { borderColor: 'claude' as const } : { borderDimColor: true })}
      >
        <Box flexDirection="row" justifyContent="space-between" alignItems="center">
          <Text size="heading" weight="semibold">{isEmpty ? '👋 Welcome to Clipnote' : '❔ What Clipnote can do'}</Text>
          {isEmpty ? null : (
            <Button key="guide-close" plain dimColor onPress={() => $.state.set(guideRef, false)}>✕ Close</Button>
          )}
        </Box>
        <Text dimColor>Save anything from your chats, keep it organized, and let Claude use it.</Text>
        {found ? (
          <Box
            marginTop={1}
            paddingX={1}
            borderStyle="round"
            borderColor="suggestion"
            flexDirection="row"
            justifyContent="space-between"
            alignItems="center"
            flexWrap="wrap"
          >
            <Text>💾 Found a backup with {found.count} note{found.count === 1 ? '' : 's'}</Text>
            <Button key="restore-found" variant="primary" onPress={() => restoreLatest($)}>↺ Restore them</Button>
          </Box>
        ) : null}
        <Box flexDirection="row" gap={1} flexWrap="wrap" marginTop={1}>
          <Button key="guide-new" {...(found ? {} : { variant: 'primary' as const })} onPress={() => composeNew($, { kind: 'manual' })}>
            ＋ Write a note
          </Button>
          {exampleCount === 0 ? (
            <Button key="guide-examples" onPress={() => addExamples($)}>🧪 Add example notes</Button>
          ) : (
            <Button key="guide-examples-off" onPress={() => removeExamples($, list)}>🧹 Remove {exampleCount} example notes</Button>
          )}
          <Button key="guide-folder" onPress={() => openFolder($)}>📂 Open notes folder</Button>
        </Box>
        {feature('f-save', '📥 Save from any chat', [
          'Select text → right-click → **📝 Add to notes**, or **✍️ Add to notes with comment…**',
          'Right-click code → **🧩 Save code snippet** · a link → **🔗 Save link** · a reply → **💬 Save this whole reply**',
          '`/note @Work +todo ! ship the fix #billing`: `@` notebook, `+` label, `!` pins, `#` tags',
          'Or just tell Claude: *save this to my notes*',
        ])}
        {feature('f-organize', '🗂 Organize', [
          'The pane opens on your **chats**: every chat that has notes, newest first. Click one to see its notes, **← All chats** to go back, **📚 All notes** for everything',
          '**✎ Rename** a chat, or **↗ Open chat** to jump back into it',
          'Labels: ☐ To do · 🔄 In progress · 🐞 Fix me · 💡 Idea · ❓ Question · ✅ Done, or **＋ New label…** (e.g. 🚀 Shipped). Set one from **🏷 Label…** on a card',
          'The chips under the search: **🏷 Label** (also pinned, remembered, colors) · **📒 Notebook** · **↕ order / 🗓 group** · **⋯ More**',
          'Tags: write `#tags` in a note, or **⋯ More → Add tags**; click a **#tag** to see every note with it',
          'Notebooks: Inbox, Work, Ideas, Learning, or your own (**＋ New notebook…**)',
          'On a card, top right: **📌** pin · **✎** edit · **⧉** copy · **↗** open the chat it came from. Below: **Label**, **Notebook** and **More** (use in prompt, remember, title, tags, color, delete; **Undo** brings a note back)',
          '**Double-click** a note’s text to edit it right in its card',
        ])}
        {feature('f-claude', '✨ Claude helps', [
          'Long notes get a short title written by Claude',
          '**⋯ More → ✨ Summarize** turns the notes in view into one note with key points and to-dos',
          '**⋯ More → 🔎 Ask** a question and Claude answers from your notes only, naming the notes it used',
          '**🧠 Remember in every chat**: Claude keeps that note in mind in new chats',
          'Ask Claude about something you saved and it searches your notes',
        ])}
        {feature('f-open', '↗ Back to the source', [
          '**↗ Open** scrolls to the message a note came from, or opens the chat it came from',
          '**⧉ Copy** copies a note; **Use in prompt** (in ⋯ More) puts it in your prompt',
        ])}
        {feature('f-files', '📄 Your files', [
          `Every notebook is a Markdown file in \`~/${MD_DIR}/\`: edit it in any editor and the changes come back here`,
          '**⋯ More**: export to Obsidian / Notion, back up, restore, sync the files',
          'A backup is saved every day by itself',
        ])}
        {feature('f-keys', '⌨️ Commands and keys', [
          '`/notes` open · `/note` add · `/notes-ask` ask · `/notes-export` · `/notes-backup` · `/notes-restore`',
          '**Esc** goes back to the chat',
        ])}
      </Box>
    ) : null

    // ---- the list of chats ----

    type ChatRow = { id: string; name: string; icon: string; items: Note[] }
    const rows: ChatRow[] = [
      ...chatIds.map(id => ({
        id,
        name: chatName(id),
        icon: '',
        items: ordered(list).filter(n => n.sessionId === id),
      })),
      ...(list.some(n => !n.sessionId)
        ? [{ id: FROM_FILES, name: 'Written in the files', icon: '', items: ordered(list).filter(n => !n.sessionId) }]
        : []),
    ]
    const latestOf = (r: ChatRow) => Math.max(...r.items.map(n => Date.parse(n.updatedAt ?? n.at) || 0))
    const sort = view.sort ?? 'recent'
    rows.sort((a, b) => {
      if (a.id === here) return -1
      if (b.id === here) return 1
      if (sort === 'count') return b.items.length - a.items.length || latestOf(b) - latestOf(a)
      if (sort === 'name') return a.name.localeCompare(b.name)
      return latestOf(b) - latestOf(a)
    })

    const chatRow = (r: ChatRow) => {
      const open = () => setView({ chat: r.id === here ? HERE : r.id, groupBy: 'day' })
      const latest = r.items.find(n => !n.pinned) ?? r.items[0]
      const preview = latest ? (latest.title ?? plainOf(latest).split('\n').find(l => l.trim() !== '') ?? '') : ''
      const tally = labels
        .map(l => ({ l, n: r.items.filter(n => n.status === l.id).length }))
        .filter(x => x.n > 0)
        .map(x => `${x.l.icon} ${x.n}`)
      const pinned = r.items.filter(n => n.pinned).length
      const facts = [
        r.id === here ? '● This chat' : undefined,
        latest ? folderName(latest.cwd) : undefined,
        ...tally,
        pinned > 0 ? `📌 ${pinned}` : undefined,
      ].filter(Boolean).join('  ·  ')
      return (
        <Box
          key={`chat-row-${r.id}`}
          flexDirection="column"
          marginTop={1}
          paddingX={1}
          paddingY={1}
          borderStyle="round"
          {...(r.id === here ? { borderColor: 'claude' as const } : { borderDimColor: true })}
          hover={{ borderColor: 'claude' }}
        >
          <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap={1}>
            <Box flexShrink={1} flexGrow={1}>
              <Button key={`chat-open-${r.id}`} plain onPress={open}>
                <Text weight="semibold" wrap="truncate-end">{r.name}</Text>
              </Button>
            </Box>
            <Text size="caption" dimColor>
              {latest ? ago(latest.updatedAt ?? latest.at, now) : ''}
            </Text>
          </Box>
          {preview ? (
            <Button key={`chat-peek-${r.id}`} plain dimColor onPress={open}>
              <Text dimColor wrap="truncate-end">{clipLine(preview, 90)}</Text>
            </Button>
          ) : null}
          <Button key={`chat-facts-${r.id}`} plain dimColor onPress={open}>
            <Text size="caption" dimColor wrap="truncate-end">
              {`${r.items.length} note${r.items.length === 1 ? '' : 's'}${facts ? `  ·  ${facts}` : ''}`}
            </Text>
          </Button>
        </Box>
      )
    }

    const chatList =
      isHome && !hasFilters && list.length > 0 ? (
        <Box flexDirection="column" marginTop={1}>
          <Box flexDirection="row" justifyContent="space-between" alignItems="center">
            <Text size="caption" weight="semibold" dimColor>
              CHATS · {rows.length}
            </Text>
            <Button key="chat-open-all" plain dimColor onPress={() => setView({ chat: ALL, groupBy: 'day' })}>
              All {list.length} notes →
            </Button>
          </Box>
          {list.some(n => n.sessionId === here) ? null : (
            <Text size="caption" dimColor>No notes from this chat yet. Select text in a reply, right-click, Add to notes.</Text>
          )}
          {rows.map(chatRow)}
        </Box>
      ) : null

    const isChatEmpty = !isHome && scoped.length === 0
    const emptyState =
      list.length > 0 && shown.length === 0 && !(isHome && !hasFilters) ? (
        <Box marginTop={1} paddingX={1} paddingY={1} borderStyle="round" borderDimColor flexDirection="column" gap={1}>
          {isChatEmpty ? (
            <Box flexDirection="column" gap={1}>
              <Text weight="semibold">No notes from this chat yet</Text>
              <Text dimColor>Select text in a reply → right-click → 📝 Add to notes, or press ＋ to write one.</Text>
            </Box>
          ) : (
            <Box flexDirection="column" gap={1}>
              <Text weight="semibold">No notes match</Text>
              <Button key="empty-clear" onPress={clearFilters}>✕ Clear filters</Button>
            </Box>
          )}
        </Box>
      ) : null

    const confirmBar = confirmClear ? (
      <Box marginTop={1} paddingX={1} borderStyle="round" borderColor="error" flexDirection="row" justifyContent="space-between" alignItems="center" flexWrap="wrap">
        <Text>🗑 Delete {isHome && !hasFilters ? `all ${list.length}` : shown.length} note{shown.length === 1 ? '' : 's'}? Undo can bring them back.</Text>
        <Box flexDirection="row" gap={1}>
          <Button
            key="clear-all"
            variant="primary"
            onPress={async () => {
              await $.state.set(confirmRef, false)
              await deleteNotes($, new Set(shown.map(n => n.id)), isHome && !hasFilters ? 'All notes deleted' : `${shown.length} notes deleted`)
            }}
          >
            Delete
          </Button>
          <Button key="clear-cancel" plain dimColor onPress={() => $.state.set(confirmRef, false)}>Cancel</Button>
        </Box>
      </Box>
    ) : null

    const notesList = isHome && !hasFilters ? null : sections.map((sec, at) => (
      <Box key={`section-${sec.key}`} flexDirection="column" marginTop={1}>
        <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap={1}>
        <Box flexDirection="row" gap={1} alignItems="center" flexWrap="wrap" flexShrink={1}>
          {sec.chat || (isHome && sec.key === FROM_FILES) ? (
            <Button
              key={`section-open-${sec.key}`}
              plain
              dimColor
              onPress={() => setView({ chat: sec.key === here ? HERE : sec.key, groupBy: 'day' })}
            >
              <Text size="caption" weight="semibold">{sec.name} · {sec.items.length} ›</Text>
            </Button>
          ) : (
            <Text size="caption" weight="semibold" dimColor>
              {groupBy === 'day' ? sec.name.toUpperCase() : sec.name} · {sec.items.length}
            </Text>
          )}
          {sec.chat ? (
            <Button key={`rename-chat-${sec.chat}`} plain dimColor onPress={() => $.state.set(namingRef, { kind: 'chat', target: sec.chat ?? '' })}>
              ✎
            </Button>
          ) : null}
          {sec.chat && sec.chat !== here && sec.items[0] ? (
            <Button key={`open-chat-${sec.chat}`} plain dimColor onPress={press => openNote($, sec.items[0] as Note, press.surface)}>
              ↗ Open chat
            </Button>
          ) : null}
        </Box>
        {at === 0 && !isHome ? <Text dimColor size="caption" wrap="truncate-end">{chatFacts}</Text> : null}
        </Box>
        {sec.items.map(card)}
      </Box>
    ))

    const footer =
      list.length > 0 ? (
        <Box flexDirection="column" marginTop={1}>
          <Text dimColor size="caption">Saved as Markdown in ~/{MD_DIR}/</Text>
        </Box>
      ) : null

    return (
      <Box flexDirection="column">
        {list.length > 0 ? searchRow : null}
        {list.length > 0 ? chips : null}
        {activeFilters}
        {busyBar}
        {undoBar}
        {confirmBar}
        {askCard}
        {namingCard}
        {composer?.mode === 'edit' ? null : composerCard}
        {guide}
        {chatHeading}
        {chatList}
        {emptyState}
        {notesList}
        {footer}
      </Box>
    )
  })
}
