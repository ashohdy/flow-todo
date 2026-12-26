# Contributing to Flow

Thanks for helping. Bug reports, Arabic phrases Flow gets wrong, docs fixes and code are all welcome, in Arabic or English.

بلّغ عن أي مشكلة أو اقترح أي فكرة بالعربي أو بالإنجليزي، زي ما يريّحك.

## Report a bug

Open an [issue](https://github.com/ashohdy/flow-todo/issues) and include:

- Your Flow version and Windows version
- What you did, what you expected and what happened
- For quick-add problems, the exact text you typed

Please remove private task names from screenshots. Never post a team code, password or Supabase key.

## Pick something to work on

Issues labelled [`good first issue`](https://github.com/ashohdy/flow-todo/labels/good%20first%20issue) are small and self-contained. Comment on one before you start, so two people don't do the same work.

For a new feature or a change to how something looks, open an issue first. [`DESIGN.md`](DESIGN.md) explains how Flow is meant to behave.

## Set up

You need Node.js 20 or newer. The app itself is built for Windows 10 and 11.

```powershell
git clone https://github.com/YOUR-USERNAME/flow-todo.git
cd flow-todo/flow-desktop
npm install
npm start
```

## Where things are

Paths are inside `flow-desktop/`, except the last one.

| Path | What it is |
|---|---|
| `board/parse.html` | The quick-add parser for Arabic and English |
| `board/head.html`, `board/body.html` | The board's styles, markup and script |
| `board/team.js`, `board/profile.js` | The team and profile screens |
| `src/` | The Windows program: windows, data, reminders and team sync |
| `test/` | Tests |
| `../supabase/schema.sql` | The team server's tables and access rules |

**Don't edit `app/Flow.html` or `app/parse.js` by hand.** They are built from `board/`. Run `npm run board` after changing anything there, and commit the built files too.

## Test your change

```powershell
npm run board
npm test
npm run e2e        # only if you changed the interface
```

If you change the parser, add a test to `test/parse.test.mjs`, like this one:

```js
check('arabic today', 'اشتري خبز النهارده', { title: 'اشتري خبز', due: '2026-12-03' });
```

The tests pretend that today is Thursday 3 December 2026.

## Open a pull request

1. Create a branch and keep the change to one topic.
2. Say what changed and why, and link the issue.
3. Add a before and after screenshot if it changes how something looks.
4. Mention which tests you ran.

By contributing, you agree that your work is released under the [MIT License](LICENSE).
