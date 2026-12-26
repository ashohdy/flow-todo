# Security

Fixes go into the latest release only, so please update Flow before reporting a problem.

## Report a problem privately

Don't describe a security problem in a public issue. If the repository's **Security** tab shows **Report a vulnerability**, use it. Otherwise, open an issue that only says you have a security report, and the maintainer will arrange a private way to send it.

Useful details are the Flow version, what an attacker could do and the steps to show it. Never send real team codes, passwords or Supabase keys.

## What Flow does with your data

- Your own cards stay on your PC, in `%APPDATA%\Flow`.
- Team cards, names and small profile photos go to the team server your leader set up. The access rules are in [`supabase/schema.sql`](supabase/schema.sql).
- Flow checks this repository's GitHub releases for updates.
- The installer isn't code-signed yet, so only download it from the [Releases page](https://github.com/ashohdy/flow-todo/releases).
