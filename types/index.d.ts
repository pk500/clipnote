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
  /** A label's id: todo, doing, fixme, idea, question, done, or one the person made. */
  status?: string
  /** Tags added from the pane; #tags written in the text count as tags too. */
  tags?: string[]
}

/** A label a note can carry, like To do or Fix me. */
export type Label = { id: string; name: string; icon: string }

/** A chat notes were taken in, by its session id. */
export type Chat = {
  /** The chat's name: the one the app shows, one the person gave it here, or its first prompt. */
  title: string
  /** ISO time it was first seen. */
  at: string
  /** Where the name came from; a name given here is never replaced. */
  source?: 'app' | 'user' | 'prompt'
}

/** What the pane is asking a name for: a new label (for a note, or '' for the filter) or a chat. */
export type Naming = { kind: 'label' | 'chat'; target: string }

/** Which notes the pane lists. */
export type View = {
  /** A notebook's name, or '' for all of them. */
  notebook: string
  /** Kept for views saved by 1.0: 'chat', 'pinned' and 'remembered' now live in `chat` and `status`. */
  scope: 'all' | 'chat' | 'pinned' | 'remembered'
  /** '' for the list of chats, '__all__' for every note, 'here' for this chat, '__files__' for notes made in the files, or a session id. */
  chat: string
  /** '' for any; a label's id; '__none__', '__pinned__' or '__remembered__'. */
  status: string
  groupBy: 'day' | 'chat' | 'label' | 'notebook'
  /** A tag without its '#', or '' for none. */
  tag: string
  query: string
  /** A project folder's name, or '' for all. */
  project: string
  color: NoteColor | ''
  /** How the list of chats is ordered. */
  sort?: 'recent' | 'count' | 'name'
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
  /** A label's id, or '' for none. */
  status?: string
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
      /** Built-in labels, then the person's own. */
      labels: Label[]
      /** Chat names by session id. */
      chats: Record<string, Chat>
      naming: Naming | null
    }
  }
}
