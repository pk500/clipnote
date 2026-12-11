import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import NoteBody from './note-body'

const MENU = { plugin: 'clipnote', component: 'ContextMenu' } as const
const PANE = {
  plugin: 'clipnote',
  component: 'Pane',
  requestId: 'clipnote',
  props: {
    title: 'Clipnote',
    isFocused: true,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const
const DIR = '/Users/demo/Documents/Clipnote'

let files: Record<string, string> = {}
const ran: string[] = []
const filled: string[] = []
const toasts: string[] = []
const asked: string[] = []
const appended: string[] = []
let status: string | undefined

// Stands for the engine beneath the mod.
const engine = (on: On, stored?: Record<string, unknown>) => {
  files = {}
  transcripts = {}
  mock.store(on, stored)
  mock.clock(on, { now: Date.now() })
  mock.env(on, { HOME: '/Users/demo', CLAUDE_CODE_HOST_SESSION_ID: 'local_abc-123' })
  on('session.id', () => ({ value: 'sess-1' }))
  on('session.cwd', () => ({ value: '/Users/demo/projects/shop' }))
  on('session.info', () => ({ value: { transcriptPath: TRANSCRIPT, platform: 'macos' } }))
  on('fs.write', (_, e) => {
    files[e.path] = e.text
    return { value: undefined }
  })
  on('fs.read', ((_: unknown, e: { path: string }) =>
    e.path in files ? { value: files[e.path] } : { deny: 'ENOENT' }) as never)
  on('fs.exists', (_, e) => ({ value: e.path in files }))
  on('fs.remove', (_, e) => {
    delete files[e.path]
    return { value: undefined }
  })
  on('fs.list', ((_: unknown, e: { path?: string }) => {
    const dir = `${e.path ?? ''}/`
    const names = new Map<string, 'file' | 'dir'>()
    for (const p of Object.keys(files)) {
      if (!p.startsWith(dir)) continue
      const rest = p.slice(dir.length)
      const [head, ...more] = rest.split('/')
      names.set(head ?? '', more.length > 0 ? 'dir' : 'file')
    }
    if (names.size === 0) return { deny: 'ENOENT' }
    return { value: [...names].map(([name, kind]) => ({ name, kind, size: 1, mtimeMs: 0, isLink: false })) }
  }) as never)
  on('process.run', (_, e) => {
    if (e.argv[0] === 'find') {
      const name = `/${e.argv[e.argv.length - 1] ?? ''}`
      const found = Object.keys(transcripts).filter(path => path.endsWith(name))
      return { value: { exitCode: 0, stdout: found.join('\n'), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (e.argv[0] === 'grep') {
      const kept = transcripts[e.argv[e.argv.length - 1] ?? '']
      return { value: { exitCode: kept ? 0 : 1, stdout: kept ?? '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    ran.push(e.argv.join(' '))
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('prompt.fill', (_, e) => {
    filled.push(e.text)
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  on('model.complete', ((_: unknown, e: { prompt: string }) => {
    asked.push(e.prompt)
    const text = e.prompt.startsWith('Write a title')
      ? 'Deploy checklist for shop'
      : e.prompt.startsWith('Answer the question')
        ? 'You decided to deploy on Fridays.'
        : 'Summary body #summary'
    return { value: { isAnswered: true, text, usage: { inputTokens: 1, outputTokens: 1 }, model: 'haiku' } }
  }) as never)
  on('session.append', ((_: unknown, e: { message: { content: { text: string }[] } }, next: (e: unknown) => unknown) => {
    appended.push(e.message.content.map(b => b.text).join(''))
    return next(e)
  }) as never)
  on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude.', scope: 'shared' }] }))
  on('tool.register', ((_: unknown, e: { name: string }) => ({ value: { tool: `mcp__clipnote__${e.name}` } })) as never)
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', ((_: unknown, e: { text?: string }) => {
    status = e.text
    return { value: undefined }
  }) as never)
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text ?? ''))
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
}

type Found = { text: string; key: string | undefined }
type Mounted = { findAll: (q: { type?: string; key?: string }) => Promise<Found[]> }
// A note's text on the desktop is drawn by a surface module (double-click to edit); its props carry the text.
const shownText = async (ui: Mounted) =>
  [
    ...(await ui.findAll({ type: 'Text' })).map(t => t.text),
    ...(await ui.findAll({ type: 'Markdown' })).map(t => t.text),
    ...(await ui.findAll({ type: 'Client' })).map((c: any) => String(c.props?.props?.text ?? '')),
  ].join('\n')
const keys = async (ui: Mounted) => (await ui.findAll({ type: 'Button' })).map(b => b.key ?? '')
const idOf = async (ui: Mounted, prefix: string) =>
  (await keys(ui)).find(k => k.startsWith(prefix))?.slice(prefix.length) ?? ''
const run = (args: Record<string, unknown>) => args as never
// The footer button under the prompt: its label, or '' when it is not drawn.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const footer = async ($: any) => {
  const ui = await $.ui.mount({ plugin: 'clipnote', component: 'SessionMode', surface: 'desktop', props: { modes: [] } })
  const button = (await ui.findAll({ key: 'open-notes' }))[0]
  await ui.unmount()
  return String(button?.props.label ?? '')
}
const TRANSCRIPT = '/Users/demo/.claude/projects/-Users-demo-projects-shop/sess-1.jsonl'
// What grep finds in each transcript: the names the app gave the chat.
let transcripts: Record<string, string> = {}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const start = async ($: any, surface: 'desktop' | 'terminal' = 'desktop') =>
  $.session.start({ cwd: '/', surface, isInteractive: true })

// The pane opens on the list of chats; most tests look at every note.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const openPane = async ($: any, surface: 'desktop' | 'terminal' = 'desktop', isAllNotes = true) => {
  const pane = await $.ui.mount({ ...PANE, surface })
  if (!isAllNotes) return pane
  if ((await pane.findAll({ key: 'back-home' })).length > 0) await pane.press({ key: 'back-home' })
  if ((await pane.findAll({ key: 'chat-open-all' })).length > 0) await pane.press({ key: 'chat-open-all' })
  return pane
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const more = (pane: any, value: string) => pane.select({ key: 'more-menu', value })

// ---------------------------------------------------------------------------

test('right-click → Add to notes makes a card; Delete has Undo; status counts', async ($, on) => {
  engine(on)
  await start($)
  const menu = await $.ui.mount({ ...MENU, surface: 'desktop', props: { selection: { text: ' remember this ', requestId: 'row-1' } } })
  expect(await keys(menu)).toEqual(['add-note', 'add-note-comment', 'show-chat-notes'])
  await menu.press({ key: 'add-note' })
  await menu.unmount()
  expect(await footer($)).toBe('📝 1 note')
  expect(status).toBeUndefined()

  for (const surface of ['terminal', 'desktop'] as const) {
    const pane = await openPane($, surface)
    const text = await shownText(pane)
    expect(text).toContain('remember this')
    expect(text).toContain('Inbox · shop · just now')
    expect(text).toContain('TODAY · 1')
    await pane.unmount()
  }

  const pane = await openPane($)
  const id = await idOf(pane, 'open-')
  await pane.select({ key: `actions-${id}`, value: 'delete' })
  expect(await shownText(pane)).toContain('Note deleted')
  await pane.press({ key: 'undo' })
  expect(await shownText(pane)).toContain('remember this')
  await pane.unmount()
})

test('code, links and whole replies get their own rows', async ($, on) => {
  engine(on)
  await start($)
  const reply = await $.ui.mount({
    plugin: 'clipnote',
    surface: 'desktop',
    component: 'AssistantMessage',
    requestId: 'reply-7',
    props: { text: 'Run **npm test** before you deploy.', isFirstOfReply: true },
  })
  await reply.unmount()

  const codeMenu = await $.ui.mount({ ...MENU, surface: 'desktop', props: { code: { text: 'npm run build', isBlock: true } } })
  expect(await keys(codeMenu)).toEqual(['add-code-note', 'add-code-comment'])
  await codeMenu.press({ key: 'add-code-note' })
  await codeMenu.unmount()

  const linkMenu = await $.ui.mount({ ...MENU, surface: 'desktop', props: { link: { href: 'https://docs.example.com/deploy', text: 'Deploy docs' } } })
  expect(await keys(linkMenu)).toEqual(['add-link'])
  await linkMenu.press({ key: 'add-link' })
  await linkMenu.unmount()

  const replyMenu = await $.ui.mount({ ...MENU, surface: 'desktop', props: { row: { component: 'AssistantMessage', requestId: 'reply-7' } } })
  expect(await keys(replyMenu)).toEqual(['add-reply'])
  await replyMenu.press({ key: 'add-reply' })
  await replyMenu.unmount()

  const inbox = files[`${DIR}/Inbox.md`] ?? ''
  expect(inbox).toContain('## 🧩')
  expect(inbox).toContain('```\nnpm run build\n```')
  expect(inbox).toContain('## 🔗 Deploy docs')
  expect(inbox).toContain('[Deploy docs](https://docs.example.com/deploy)')
  expect(inbox).toContain('## 💬')
  expect(inbox).toContain('Run **npm test** before you deploy.')
})

test('Add with comment opens the composer; #tags become filter chips', async ($, on) => {
  engine(on)
  await start($)
  const menu = await $.ui.mount({ ...MENU, surface: 'desktop', props: { selection: { text: 'Use pnpm, not npm' } } })
  await menu.press({ key: 'add-note-comment' })
  await menu.unmount()

  const pane = await openPane($)
  expect(await shownText(pane)).toContain('Add with comment')
  await pane.input({ key: 'composer-comment', text: 'Team rule #tooling', kind: 'change' })
  await pane.press({ key: 'composer-save' })

  const text = await shownText(pane)
  expect(text).toContain('Team rule #tooling')
  expect(text).toContain('> Use pnpm, not npm')
  const id = await idOf(pane, 'open-')
  await pane.press({ key: `taglinks-${id}`, link: { href: 'clipnote://tag/tooling' } })
  expect(await keys(pane)).toContain('clear-tag')
  await pane.unmount()
})

test('/note quick add: @notebook, Notebook:, ! pins, new notebooks', async ($, on) => {
  engine(on)
  await start($)
  await $.command.run(run({ command: 'note', args: '@Work ! ship the invoice fix #billing' }))
  await $.command.run(run({ command: 'note', args: 'ideas: dark mode for the pane' }))
  await $.command.run(run({ command: 'note', args: '@Recipes dal makhani' }))
  await $.command.run(run({ command: 'note', args: 'Note: plain text stays whole' }))

  expect(files[`${DIR}/Work.md`]).toContain('ship the invoice fix #billing')
  expect(files[`${DIR}/Work.md`]).toContain('📌 pinned')
  expect(files[`${DIR}/Ideas.md`]).toContain('dark mode for the pane')
  expect(files[`${DIR}/Recipes.md`]).toContain('dal makhani')
  expect(files[`${DIR}/Inbox.md`]).toContain('Note: plain text stays whole')
})

test('search, pin, color, project filter, edit, move and Use in prompt', async ($, on) => {
  engine(on, {
    notes: [
      { id: 'other', text: 'blog post idea', at: '2026-12-01T10:00:00.000Z', cwd: '/x/blog' },
    ],
  })
  await start($)
  await $.command.run(run({ command: 'note', args: 'alpha idea' }))
  await $.command.run(run({ command: 'note', args: 'beta idea' }))

  const pane = await openPane($)
  const ids = (await keys(pane)).filter(k => k.startsWith('open-')).map(k => k.slice(5))
  const [beta, alpha] = ids as [string, string]

  await pane.input({ key: 'search', text: 'alpha', kind: 'change' })
  expect(await shownText(pane)).not.toContain('beta idea')
  await pane.press({ key: 'clear-filters' })
  expect(await shownText(pane)).toContain('beta idea')

  // Search finds a project by its folder's name.
  await pane.input({ key: 'search', text: 'blog', kind: 'change' })
  expect(await shownText(pane)).toContain('blog post idea')
  expect(await shownText(pane)).not.toContain('alpha idea')
  await pane.press({ key: 'clear-filters' })

  await pane.press({ key: `pin-${alpha}` })
  expect(await shownText(pane)).toContain('PINNED · 1')

  await pane.select({ key: `actions-${alpha}`, value: 'color:red' })
  await pane.select({ key: 'label-filter', value: 'color:red' })
  expect(await shownText(pane)).toContain('alpha idea')
  expect(await shownText(pane)).not.toContain('beta idea')
  await pane.press({ key: 'clear-filters' })

  await pane.select({ key: `move-${alpha}`, value: 'Work' })
  expect(await shownText(pane)).toContain('Work · shop')

  await pane.press({ key: `edit-${alpha}` })
  await pane.input({ key: 'composer-text', text: 'alpha idea, refined', kind: 'change' })
  await pane.press({ key: 'composer-save' })
  expect(await shownText(pane)).toContain('alpha idea, refined')

  filled.length = 0
  await pane.select({ key: `actions-${beta}`, value: 'prompt' })
  expect(filled).toEqual(['> beta idea\n\n'])
  await pane.unmount()

  expect(files[`${DIR}/Work.md`]).toContain('alpha idea, refined')
  expect(files[`${DIR}/Work.md`]).toContain('🔴 red')
})

test('long notes get a title from Claude; Summarize files a summary note', async ($, on) => {
  engine(on)
  await start($)
  const long = 'Steps: '.concat('build, test, tag the release, push the image. '.repeat(5))
  await $.command.run(run({ command: 'note', args: long }))

  const pane = await openPane($)
  await more(pane, 'summarize')
  expect(asked.some(p => p.startsWith('Write a title'))).toBe(true)
  const text = await shownText(pane)
  expect(text).toContain('Deploy checklist for shop')
  expect(text).toContain('Summary · all notebooks')
  expect(text).toContain('Summary body')
  await pane.unmount()
})

test('Ask your notes answers from the notes and can save the answer', async ($, on) => {
  engine(on, { notes: [{ id: 'd', text: 'We deploy on Fridays #deploy', at: '2026-12-07T10:00:00.000Z' }] })
  await start($)
  const pane = await openPane($)
  await more(pane, 'ask')
  await pane.input({ key: 'ask-question', text: 'When do we deploy?' })
  expect(asked.at(-1)).toContain('We deploy on Fridays')
  expect(await shownText(pane)).toContain('You decided to deploy on Fridays.')
  await pane.press({ key: 'ask-save' })
  expect(files[`${DIR}/Inbox.md`]).toContain('## 🔎 When do we deploy?')
  await pane.unmount()
})

test('Remember in every chat: tells this chat and adds the note to new chats\' prompt', async ($, on) => {
  engine(on, { notes: [{ id: 'r', text: 'Always answer in Hinglish', at: '2026-12-07T10:00:00.000Z' }] })
  await start($)
  const pane = await openPane($)
  await pane.select({ key: 'actions-r', value: 'remember' })
  expect(appended.at(-1)).toContain('Always answer in Hinglish')
  expect(await footer($)).toBe('📝 1 note · 🧠 1')
  await pane.unmount()

  const composed = await $.prompt.compose(run({ model: 'm', promptModel: 'm', surfaces: [], tools: [], outputStyle: null, traits: [] })) as unknown as { sections: { id: string; text: string }[] }
  const section = composed.sections.find(s => s.id === 'clipnote:notes')
  expect(section?.text).toContain('<remembered_notes>')
  expect(section?.text).toContain('Always answer in Hinglish')
})

test('Claude can search and add notes through its tools', async ($, on) => {
  engine(on, { notes: [{ id: 's', text: 'Stripe keys live in 1Password', title: 'Where secrets live', at: '2026-12-07T10:00:00.000Z' }] })
  await start($)
  const found = await $.tool.call(run({ tool: 'mcp__clipnote__search_notes', query: 'stripe' }))
  // An MCP tool's result must be text (or content blocks): an object is refused by the engine.
  expect(typeof (found as { result?: unknown }).result).toBe('string')
  expect((found as { result: string }).result).toContain('Stripe keys live in 1Password')

  const saved = await $.tool.call(run({ tool: 'mcp__clipnote__add_note', text: 'Rotate keys monthly', notebook: 'Security' }))
  expect(typeof (saved as { result?: unknown }).result).toBe('string')
  expect(files[`${DIR}/Security.md`]).toContain('Rotate keys monthly')
})

test('edits in the Markdown files come back: text, new sections, deletes', async ($, on) => {
  engine(on, {
    notes: [
      { id: 'k1', text: 'keep me', at: '2026-12-07T10:00:00.000Z', notebook: 'Work' },
      { id: 'k2', text: 'delete me', at: '2026-12-07T11:00:00.000Z', notebook: 'Work' },
    ],
  })
  await start($)
  const path = `${DIR}/Work.md`
  const original = files[path] ?? ''
  expect(original).toContain('<!-- note:k1 -->')

  // The person edits the file in their editor.
  const edited = original
    .replace('keep me', 'keep me, edited in Obsidian')
    .replace(/<!-- note:k2 -->[\s\S]*?<!-- \/note -->\n/, '')
    .concat('\n## Groceries\n\nmilk, eggs #home\n')
  files[path] = edited

  const pane = await openPane($)
  await more(pane, 'sync')
  const text = await shownText(pane)
  expect(text).toContain('keep me, edited in Obsidian')
  expect(text).toContain('milk, eggs #home')
  expect(text).not.toContain('delete me')
  expect(text).toContain('1 note removed in the Markdown files')
  expect(toasts.some(t => t.startsWith('Synced 3 changes'))).toBe(true)
  // The file is rewritten in the mod's own form, so the new section now has its marker.
  expect((files[path] ?? '').match(/<!-- note:/g)?.length).toBe(2)
  await pane.unmount()
})

test('export writes one Markdown file per note with front matter; backup and restore', async ($, on) => {
  engine(on, { notes: [{ id: 'e1', text: 'export me #x', title: 'Export test', at: '2026-12-07T10:00:00.000Z', notebook: 'Ideas' }] })
  await start($)
  await $.command.run(run({ command: 'notes-export', args: '' }))
  const exported = Object.entries(files).find(([p]) => p.includes('/Export ') && p.endsWith('/Ideas/2026-12-07 Export test.md'))
  expect(exported?.[1]).toContain('title: "Export test"')
  expect(exported?.[1]).toContain('tags: ["x"]')
  expect(exported?.[1]).toContain('notebook: "Ideas"')

  await $.command.run(run({ command: 'notes-backup', args: '' }))
  const backupPath = Object.keys(files).find(p => p.startsWith(`${DIR}/Backups/notes-`) && !p.endsWith('-auto.json'))
  expect(backupPath).toBeDefined()

  const pane = await openPane($)
  const id = await idOf(pane, 'open-')
  await pane.select({ key: `actions-${id}`, value: 'delete' })
  await pane.press({ key: 'undo-dismiss' })
  expect(await shownText(pane)).not.toContain('export me')
  await pane.unmount()

  await $.command.run(run({ command: 'notes-restore', args: backupPath ?? '' }))
  const again = await openPane($)
  expect(await shownText(again)).toContain('export me')
  await again.unmount()
})

test('a new notebook can be made from the filter', async ($, on) => {
  engine(on, { notes: [{ id: 'x', text: 'seed', at: '2026-12-01T10:00:00.000Z' }] })
  await start($)
  const pane = await openPane($)
  await pane.select({ key: 'notebook-filter', value: '__new__' })
  await pane.input({ key: 'notebook-name', text: 'Project X' })
  expect(toasts).toContain('Notebook “Project X” ready')
  expect(await shownText(pane)).toContain('No notes match')
  await pane.unmount()
})

test('Open on a note from another desktop chat opens that chat', async ($, on) => {
  engine(on, {
    notes: [{ id: 'n1', text: 'old idea', at: '2026-12-07T10:00:00.000Z', sessionId: 'sess-OTHER', hostSessionId: 'local_other-9', cwd: '/x/blog' }],
  })
  await start($)
  const pane = await openPane($)
  ran.length = 0
  await pane.press({ key: 'open-n1' })
  expect(ran).toEqual(['open claude://code/continue?session=local_other-9'])
  await pane.unmount()
})

test('notes from earlier versions still show, in Inbox', async ($, on) => {
  engine(on, { notes: [{ id: 'a', text: 'from yesterday', at: '2026-12-07T10:00:00.000Z' }] })
  await start($)
  const pane = await openPane($)
  const text = await shownText(pane)
  expect(text).toContain('from yesterday')
  expect(text).toContain('Inbox · 4d ago')
  await pane.unmount()
})

test('an older version\'s file (no markers) is rewritten, never read as deletes or new notes', async ($, on) => {
  engine(on, { notes: [{ id: 'o1', text: 'old note', at: '2026-12-07T10:00:00.000Z' }] })
  await start($)
  const path = `${DIR}/Inbox.md`
  files[path] = '# Inbox\n\n_1 note · written by the clipnote mod._\n\n## 📝 2026-12-07 10:00\n\n_2026-12-07 10:00_\n\nold note\n\n---\n'
  const pane = await openPane($)
  await more(pane, 'sync')
  expect(toasts).toContain('Markdown files and notes already match')
  expect((await shownText(pane)).match(/old note/g)?.length).toBe(1)
  expect(files[path]).toContain('<!-- note:o1 -->')
  await pane.unmount()
})

test('a new notebook file made by hand is read in', async ($, on) => {
  engine(on, { notes: [{ id: 'z', text: 'seed', at: '2026-12-07T10:00:00.000Z' }] })
  await start($)
  files[`${DIR}/Recipes.md`] = '# Recipes\n\n## Dal makhani\n\nSoak overnight. #food\n'
  const pane = await openPane($)
  await more(pane, 'sync')
  const text = await shownText(pane)
  expect(text).toContain('Dal makhani')
  expect(text).toContain('Recipes · ')
  await pane.unmount()
})

test('an empty pane welcomes with every feature, restores an old backup, and adds examples', async ($, on) => {
  engine(on)
  // A backup left by the mod under its old name.
  files['/Users/demo/Documents/Claude Notes/Backups/notes-2026-12-08-0215-auto.json'] = JSON.stringify({
    format: 'chat-notes-backup',
    version: 1,
    notebooks: ['Inbox'],
    notes: [{ id: 'old-1', text: 'from before the rename', at: '2026-12-07T10:00:00.000Z' }],
  })
  await start($)
  const pane = await openPane($)
  const welcome = await shownText(pane)
  for (const part of ['Welcome to Clipnote', 'Found a backup with 1 note', 'Save from any chat', 'Organize', 'Claude helps', 'Back to the source', 'Your files', 'Commands and keys']) {
    expect(welcome).toContain(part)
  }
  expect(await keys(pane)).toEqual(expect.arrayContaining(['restore-found', 'guide-new', 'guide-examples', 'guide-folder']))

  await pane.press({ key: 'restore-found' })
  expect(await shownText(pane)).toContain('from before the rename')
  expect(await shownText(pane)).not.toContain('Welcome to Clipnote')

  // With notes, the pane opens on the chats; the guide opens from ⋯ More and closes again.
  expect(await keys(pane)).toContain('chat-open-__files__')
  await pane.press({ key: 'chat-open-all' })
  await more(pane, 'guide')
  expect(await shownText(pane)).toContain('What Clipnote can do')
  await pane.press({ key: 'guide-examples' })
  expect(await shownText(pane)).toContain('Release checklist')
  expect(await keys(pane)).toContain('guide-examples-off')
  await pane.press({ key: 'guide-examples-off' })
  expect(await shownText(pane)).not.toContain('Release checklist')
  await pane.press({ key: 'guide-close' })
  expect(await shownText(pane)).not.toContain('What Clipnote can do')

  await more(pane, 'guide')
  await pane.press({ key: 'guide-folder' })
  expect(ran).toContain('open /Users/demo/Documents/Clipnote')
  await pane.unmount()
})

test('each chat keeps its own notes: this chat first, other chats by name, group by chat, rename', async ($, on) => {
  engine(on, {
    notes: [{ id: 'far', text: 'from the payments chat', at: '2026-12-07T10:00:00.000Z', sessionId: 'sess-2', cwd: '/Users/demo/projects/pay' }],
    chats: { 'sess-2': { title: 'Payments rollout', at: '2026-12-07T09:00:00.000Z' } },
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))
  await start($)
  // The first prompt names this chat.
  await $.prompt.submit(run({ text: 'How do I ship the invoice fix?\nmore detail' }))

  // The pane opens on the list of chats.
  const pane = await openPane($, 'desktop', false)
  let home = await shownText(pane)
  expect(home).toContain('No notes from this chat yet')
  expect(home).toContain('Payments rollout')
  expect(home).toContain('from the payments chat')
  expect(home).toContain('1 note  ·  pay')

  // A chat opens to its notes, and ← All chats goes back.
  await pane.press({ key: 'chat-open-sess-2' })
  expect(await keys(pane)).toContain('back-home')
  expect(await shownText(pane)).toContain('Payments rollout')
  expect(await shownText(pane)).toContain('from the payments chat')
  await pane.press({ key: 'back-home' })

  // A note saved from the list shows this chat's notes.
  await $.command.run(run({ command: 'note', args: 'here and now' }))
  expect(await shownText(pane)).toContain('here and now')
  expect(await shownText(pane)).not.toContain('from the payments chat')
  expect(await shownText(pane)).toContain('How do I ship the invoice fix?')
  await pane.press({ key: 'back-home' })
  home = await shownText(pane)
  expect(home).toContain('● This chat')
  expect(home.indexOf('How do I ship the invoice fix?')).toBeGreaterThan(-1)
  expect(home.indexOf('How do I ship')).toBeLessThan(home.indexOf('Payments rollout'))
  expect(home).not.toContain('No notes from this chat yet')

  // Searching from the list looks in every chat, grouped by chat.
  await pane.input({ key: 'search', text: 'payments', kind: 'change' })
  expect(await shownText(pane)).toContain('Payments rollout · 1 ›')
  await pane.press({ key: 'section-open-sess-2' })
  expect(await keys(pane)).toContain('back-home')
  await pane.press({ key: 'back-home' })
  await pane.press({ key: 'clear-filters' })

  await pane.press({ key: 'chat-open-all' })
  await pane.select({ key: 'group-by', value: 'chat' })
  const grouped = await shownText(pane)
  expect(grouped).toContain('How do I ship the invoice fix? · 1 ›')
  expect(grouped).toContain('Payments rollout · 1 ›')
  expect(await keys(pane)).toContain('open-chat-sess-2')

  await pane.press({ key: 'rename-chat-sess-2' })
  await pane.input({ key: 'chat-name', text: 'Stripe launch', kind: 'submit' })
  expect(await shownText(pane)).toContain('Stripe launch · 1')
  await pane.unmount()
})

test('labels: built-in and new ones, from the card, /note +label and Claude; filter and group by label; tags', async ($, on) => {
  engine(on)
  await start($)
  await $.command.run(run({ command: 'note', args: '+fixme login breaks on Safari' }))
  await $.command.run(run({ command: 'note', args: 'try dark mode' }))
  await $.tool.call(run({ tool: 'mcp__clipnote__add_note', text: 'write the runbook', label: 'To do', tags: ['#Ops', 'docs'] }))

  const pane = await openPane($)
  // Each card's label shows in its label menu.
  const labelsShown = async () => (await pane.findAll({ type: 'Select' })).filter((x: any) => (x.key ?? '').startsWith('label-') && x.key !== 'label-filter').map((x: any) => x.props.value)
  expect(await labelsShown()).toEqual(expect.arrayContaining(['fixme', 'todo']))
  const ids = (await keys(pane)).filter(k => k.startsWith('open-') && !k.startsWith('open-chat')).map(k => k.slice(5))
  // Tags show as links that filter.
  expect(await shownText(pane)).toContain('[#ops](clipnote://tag/ops)')
  // The dark-mode note's id, from its section in the notebook file.
  const darkId = ids.find(id => (files[`${DIR}/Inbox.md`] ?? '').split(`<!-- note:${id} -->`)[1]?.split('<!-- /note -->')[0]?.includes('try dark mode')) as string
  expect(darkId).toBeDefined()
  await pane.select({ key: `label-${darkId}`, value: 'idea' })
  expect(await labelsShown()).toContain('idea')

  // A label of their own, made from the card.
  await pane.select({ key: `label-${darkId}`, value: '__new_label__' })
  await pane.input({ key: 'label-name', text: '🚀 Shipped', kind: 'submit' })
  expect(await labelsShown()).toContain('shipped')

  await pane.select({ key: 'label-filter', value: 'fixme' })
  expect(await shownText(pane)).toContain('login breaks on Safari')
  expect(await shownText(pane)).not.toContain('try dark mode')
  await pane.select({ key: 'label-filter', value: '__all__' })

  await pane.select({ key: 'group-by', value: 'label' })
  const grouped = await shownText(pane)
  expect(grouped.indexOf('☐ To do · 1')).toBeLessThan(grouped.indexOf('🐞 Fix me · 1'))
  expect(grouped).toContain('🚀 Shipped · 1')

  // Tags from ⋯ More, and taking one off again.
  await pane.select({ key: `actions-${darkId}`, value: 'tags' })
  await pane.input({ key: `tags-${darkId}`, text: '#UI, design', kind: 'submit' })
  expect(await shownText(pane)).toContain('[#ui](clipnote://tag/ui)')
  await pane.press({ key: `untag-${darkId}-ui` })
  expect(await keys(pane)).not.toContain(`untag-${darkId}-ui`)
  expect(await keys(pane)).toContain(`untag-${darkId}-design`)
  await pane.unmount()

  // Claude can look notes up by label, and the files show it.
  const found = (await $.tool.call(run({ tool: 'mcp__clipnote__search_notes', label: 'fix me' }))) as { result: string }
  expect(found.result).toContain('login breaks on Safari')
  expect(found.result).not.toContain('runbook')
  expect(files[`${DIR}/Inbox.md`]).toContain('🐞 Fix me')
})

test('right-click on text already saved: open the chat it was saved in, or show it in Clipnote; titles open too', async ($, on) => {
  engine(on, {
    notes: [{
      id: 'pay', title: 'Rollout plan', text: 'Ship behind a feature flag, then go to 50% and 100%.',
      at: '2026-12-07T10:00:00.000Z', sessionId: 'sess-2', hostSessionId: 'local_pay-chat',
    }],
    chats: { 'sess-2': { title: 'Payments rollout', at: '2026-12-07T09:00:00.000Z' } },
  })
  await start($)
  const menu = await $.ui.mount({ ...MENU, surface: 'desktop', props: { selection: { text: 'feature flag, then go to 50%' } } })
  expect(await keys(menu)).toEqual(['add-note', 'add-note-comment', 'open-source-chat', 'show-in-clipnote'])
  expect(await shownText(menu)).toContain('Payments rollout')
  await menu.press({ key: 'open-source-chat' })
  expect(ran.at(-1)).toBe('open claude://code/continue?session=local_pay-chat')

  await menu.press({ key: 'show-in-clipnote' })
  await menu.unmount()
  const pane = await openPane($, 'desktop', false)
  expect(await shownText(pane)).toContain('Ship behind a feature flag')

  ran.length = 0
  await pane.press({ key: 'title-open-pay', link: { href: 'clipnote://open' } })
  expect(ran.at(-1)).toBe('open claude://code/continue?session=local_pay-chat')
  await pane.unmount()
})

test('chats are named as the app names them, unless renamed here', async ($, on) => {
  engine(on, {
    notes: [
      { id: 'a', text: 'here note', at: '2026-12-07T10:00:00.000Z', sessionId: 'sess-1', cwd: '/Users/demo/projects/shop' },
      { id: 'b', text: 'pay note', at: '2026-12-07T09:00:00.000Z', sessionId: 'sess-2', cwd: '/Users/demo/projects/pay' },
      { id: 'c', text: 'mine note', at: '2026-12-07T08:00:00.000Z', sessionId: 'sess-3', cwd: '/Users/demo/projects/pay' },
    ],
    chats: {
      'sess-1': { title: 'Yes, trash it', at: '2026-12-07T09:00:00.000Z', source: 'prompt' },
      'sess-3': { title: 'My own name', at: '2026-12-07T09:00:00.000Z', source: 'user' },
    },
  })
  transcripts[TRANSCRIPT] = '"customTitle":"Old name"\n"customTitle":"Notes creation from chat"\n'
  transcripts['/Users/demo/.claude/projects/-Users-demo-elsewhere/sess-2.jsonl'] = '"customTitle":"Payments rollout"\n'
  transcripts['/Users/demo/.claude/projects/-Users-demo-projects-pay/sess-3.jsonl'] = '"customTitle":"App name"\n'
  await start($)
  await $.command.run(run({ command: 'notes', args: '' }))
  const pane = await openPane($, 'desktop', false)
  const home = await shownText(pane)
  expect(home).toContain('Notes creation from chat')
  expect(home).not.toContain('Yes, trash it')
  expect(home).toContain('Payments rollout')
  expect(home).toContain('My own name')
  expect(home).not.toContain('App name')
  await pane.unmount()
})

test('a double-click on a note\'s text asks to edit it; a single click does not', async ($, on) => {
  engine(on, { notes: [{ id: 'd1', text: 'double me', at: '2026-12-07T10:00:00.000Z' }] })
  await start($)
  const pane = await openPane($)
  const region = (await pane.findAll({ type: 'Client' })).find((c: any) => c.key === 'body-d1')
  expect(String((region as any)?.props?.module)).toContain('note-body.tsx')
  await pane.unmount()

  // The surface module itself, with a stand-in surface.
  const posted: unknown[] = []
  let pointer: (e: { type: string; button?: string; x: number; y: number }) => void = () => {}
  let state: { lastUp: number } | undefined
  const surface = {
    elements: { Markdown: (p: unknown) => p },
    get state() { return state },
    setState: (next: { lastUp: number }) => { state = next },
    onPointer: (fn: typeof pointer) => { pointer = fn; return () => {} },
    post: (data: unknown) => { posted.push(data) },
  }
  NoteBody({ id: 'd1', text: 'double me', isDim: false }, surface as never)
  pointer({ type: 'up', button: 'left', x: 1, y: 0 })
  expect(posted).toEqual([])
  pointer({ type: 'up', button: 'left', x: 1, y: 0 })
  expect(posted).toEqual([{ edit: 'd1' }])
})
