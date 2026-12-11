import type { ClientModule } from 'claude-code'

/** A note's text, drawn so that a double-click on it opens the editor. */
type Props = { id: string; text: string; isDim: boolean }
type State = { lastUp: number }

const DOUBLE_CLICK_MS = 450

const NoteBody: ClientModule<Props, State> = (props, surface) => {
  surface.onPointer(event => {
    if (event.type !== 'up' || event.button !== 'left') return
    const now = Date.now()
    if (now - (surface.state?.lastUp ?? 0) <= DOUBLE_CLICK_MS) {
      surface.post({ edit: props.id })
      surface.setState({ lastUp: 0 })
    } else {
      surface.setState({ lastUp: now })
    }
  })
  return surface.elements.Markdown({ text: props.text, dimColor: props.isDim })
}

export default NoteBody
