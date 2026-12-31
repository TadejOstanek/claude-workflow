---
description: Generic, repo-agnostic pull request workflow - draft PR with a concise description. Fallback for repos that don't define their own creating-pull-requests skill. Standalone; no workflow state.
argument-hint: [title/description hint] [ready]
---

# /workflow:creating-pull-requests

The fallback PR-creation workflow for repos without their own `.claude/skills/creating-pull-requests/` skill, which takes precedence when present.
Not part of the change pipeline.

Input: `$ARGUMENTS`, an optional title or description hint, or `ready` to open non-draft (default is draft).

## 1. Determine the base branch

Usually `main`; confirm the current branch has commits ahead of it (`git log <base>..HEAD`).

## 2. Check for a repo PR template

Look for `.github/PULL_REQUEST_TEMPLATE.md` or `.github/PULL_REQUEST_TEMPLATE/*.md`.
If found, follow its structure; otherwise use the sections below.

## 3. Draft the title and body

Keep it short; the description's job is to add what the diff doesn't say.

- Summary: one or two sentences on why, only if the title doesn't already make it obvious.
- Changes: bulleted, action-verb ("Add X", "Drop Y", "Rename Z"), naming the subject (function, class, endpoint, setting) rather than the file path.
- Test plan: concrete manual QA steps if there's a user-facing surface to exercise, otherwise a short checklist.
  Skip it if there's nothing to manually test, and don't pad it with "verified locally".

Don't include a "Generated with Claude Code" footer or similar attribution.

## 4. Push and create

```bash
git push -u origin HEAD    # if not already tracking a remote
gh pr create --draft --title "<title>" --body "<body>"   # omit --draft only if $ARGUMENTS said "ready"
```

Report the PR URL.

## 5. Updating an existing PR description

Start from the latest description on GitHub (`gh pr view <number> --json body`), not from what's in the session.

## 6. Generating a PR description only (no PR yet)

Output the description inside a triple-backtick `markdown` fence so it can be pasted elsewhere, without pushing or creating anything.
