export type NoteKind = 'text' | 'code' | 'reply' | 'summary' | 'manual' | 'link' | 'answer'

export type NoteColor = 'red' | 'yellow' | 'green' | 'blue' | 'purple'

export type Note = {
  id: string
  /** What was captured: the selected text, code, a whole reply, a link, or typed text. Markdown. */
  text: string
  /** The person's own words about it, added with "Add with comment". */
  comment?: string
  /** A short title, written by Claude for longer notes, or by the person. */
  title?: string
  /** The notebook it is filed in. */
  notebook?: string
  kind?: NoteKind
  color?: NoteColor
  /** Sent to Claude at the start of every chat. */
  remember?: boolean
  /** ISO time the note was added. */
  at: string
  /** ISO time it was last edited. */
  updatedAt?: string
  /** The engine's session id where the note was taken. */
  sessionId?: string
  /** The desktop app's session id (local_…), to reopen that chat. */
  hostSessionId?: string
  /** The transcript row the text came from, to scroll back to it. */
  rowId?: string
  /** The project folder of that session. */
  cwd?: string
  pinned?: boolean
}

/** Which notes the pane lists. */
export type View = {
  /** A notebook's name, or '' for all of them. */
  notebook: string
  scope: 'all' | 'chat' | 'pinned' | 'remembered'
  /** A tag without its '#', or '' for none. */
  tag: string
  query: string
  /** A project folder's name, or '' for all. */
  project: string
  color: NoteColor | ''
}

/** The editor card at the top of the pane: a new note being written, or one being edited. */
export type Composer = {
  mode: 'new' | 'edit'
  /** The note being edited (mode 'edit'). */
  id?: string
  /** The captured text; editable when editing or writing from scratch. */
  text: string
  comment: string
  title: string
  notebook: string
  kind: NoteKind
  rowId?: string
  /** True while the person types a new notebook's name. */
  isNamingNotebook?: boolean
}

/** What the last delete or clear took, so Undo can put it back. */
export type Undo = { label: string; notes: Note[] }

/** The "Ask your notes" card. */
export type Ask = {
  question: string
  answer: string
  /** How many notes the answer was drawn from. */
  count: number
  isBusy: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'clipnote': {
      notes: Shaped<Note[]>
      notebooks: string[]
      view: View
      composer: Composer | null
      /** The note whose ⋯ menu is open. */
      menuFor: string
      /** Notes shown in full. */
      expanded: string[]
      undo: Undo | null
      /** What the pane is doing now ("Summarizing…"), or ''. */
      busy: string
      confirmClear: boolean
      ask: Ask | null
      /** The footer's ⋯ menu (export, backup, restore). */
      isToolsOpen: boolean
      /** The feature guide, opened with ❔ Guide; always shown while there are no notes. */
      isGuideOpen: boolean
    }
  }
}
