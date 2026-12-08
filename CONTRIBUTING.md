# Contributing

Thanks for helping make chat-notes better. Bug reports, ideas and pull requests are all welcome.

## Reporting a bug

Open an issue with:

- what you did, what you expected, and what happened instead
- your Claude Code version (`claude --version`) and where you use it (desktop app, terminal, IDE)
- any line the transcript shows naming `chat-notes` (a hook that failed prints one)

Please don't paste notes that hold private data.

## Working on the code

The whole mod is three files:

| File | What it is |
| --- | --- |
| `hooks/register.tsx` | The hooks module: commands, right-click menu, the pane, tools, sync |
| `types/index.d.ts` | The types of a note and of the state the pane keeps |
| `hooks/notes.test.tsx` | Tests, run by Claude Code's own test kit |

### Run it from your clone

```bash
claude --plugin-dir /path/to/chat-notes
```

Claude Code reloads the mod when its files change.

### Check it

```bash
claude plugin validate .
```

```bash
claude plugin test .
```

Once Claude Code has loaded the mod, it writes the API types to `.claude-plugin/types/`, and you can type-check with TypeScript 5.4 or newer:

```bash
npx tsc -p .
```

### Pull requests

- Keep one change per pull request, and add or update a test in `hooks/notes.test.tsx` for it.
- `claude plugin validate .` and `claude plugin test .` should both pass.
- Add a line to `CHANGELOG.md` under a new "Unreleased" heading.
- Note data is stored as JSON in Claude Code's plugin store. If you change the shape of a note, keep old notes readable (see `isNote` and `asNotes`).

## License

By contributing, you agree that your contributions are licensed under the MIT License in `LICENSE`.
