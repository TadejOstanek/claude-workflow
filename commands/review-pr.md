---
description: Review a GitHub PR — parallel, adversarially-verified dimensions (spec-satisfaction, correctness, conventions, concurrency). Terminal report by default; --comment posts to the PR. Standalone; no workflow state.
argument-hint: <PR link or number> [--comment]
---

# /workflow:review-pr

Review a coworker's pull request for correctness, conventions and concurrency, with special attention to whether the code satisfies its spec.
The spec is assembled from any doc or markdown files the PR changed, its description, and anything the user pastes from the story.
This is standalone and doesn't touch `.workflow/` state.
It is read-only: the only thing it may write is a PR comment, and only with `--comment`.
It runs the Workflow tool (`workflows/pr-review.js`) synchronously, so the report comes back in this turn.

Input: `$ARGUMENTS`

## 1. Parse arguments

- The PR: a number (`123`) or a URL (`https://github.com/<owner>/<repo>/pull/123`).
  If the URL names a different repo than the current one, pass `--repo <owner>/<repo>` to `gh`.
- `--comment`: post the findings back to the PR.
- `--model <model>` (optional): run every review agent on this model (e.g. `sonnet`) instead of the session's.
- Anything else: print usage and stop.

## 2. Resolve the PR (read-only `gh`)

```bash
gh pr view <ref> [--repo <owner/repo>] --json number,title,url,state,isDraft,baseRefName,headRefName,headRefOid,headRepositoryOwner,author,body
```

Capture `prNumber`, `title`, `url`, `baseRef` (= `baseRefName`; don't assume `main`), `headSha` (= `headRefOid`, for `--comment` permalinks), `repo` (owner/repo of the base), and `prBody` (= `body`).
If the PR can't be resolved, stop with the error.
A human asked for this review, so don't skip drafts or trivial PRs; if it's closed or merged, note it and proceed.

## 3. Check out the PR into an isolated worktree

This gives the review agents the PR's files locally without disturbing the current branch or working tree.

```bash
REPO_ROOT=$(git rev-parse --show-toplevel)
WT="$REPO_ROOT/.claude/worktrees/pr-review-<prNumber>"
git worktree remove --force "$WT" 2>/dev/null || true      # clear any stale one
git worktree add --detach "$WT" "<baseRef>"
git -C "$WT" fetch origin "pull/<prNumber>/head"            # resolves on origin even for fork PRs
git -C "$WT" checkout FETCH_HEAD
```

If `git worktree add` fails, use a `mktemp -d` path instead.
Step 8 removes the worktree on every exit path.

## 4. Assemble the spec (inside the worktree)

- List the changed files with the three-dot diff, which matches GitHub: `git -C "$WT" diff --name-only "<baseRef>...HEAD"`.
- Every changed `*.md` file counts as a spec source; collect their absolute paths as `specDocs`.
  `spec-auditor` reads them itself.
- `prBody` from step 2 is another source (may be empty).
- Ask the user once, whatever the other sources turned up: "Do you have the acceptance criteria / spec from the story for this PR? Paste it in, or say no to skip."
  Capture the answer as `userSpec` (`null` if they decline).
- The spec dimension runs if any of `specDocs`, `prBody`, `userSpec` is non-empty, and is reported N/A otherwise.
- Optionally detect a test command per `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/test-runner-detection.md`, scanning the worktree, or pass `null`.
  Don't block on it.

## 5. Launch the Workflow (synchronous)

Call the Workflow tool with `name: "workflow:pr-review"`, `run_in_background: false`, and these `args` (the script reads these exact keys):

```json
{
  "prNumber": <number>, "title": "<title>", "url": "<url>",
  "workdir": "<abs worktree path>", "baseRef": "<PR base branch>",
  "headSha": "<headRefOid>", "repo": "<owner/repo>",
  "specDocs": [ "<abs path>", "..." ], "prBody": "<PR description or empty string>", "userSpec": "<pasted text or null>",
  "testCmd": "<detected or null>",
  "model": "<--model value or null>"
}
```

The script runs finders, adversarial verification and dedup, and returns the review result (see its `return`).

## 6. Print the terminal report (always)

- A header with the PR title and url, whether the spec dimension ran (and against what: N docs, the PR description, user-provided text) or was N/A, and whether tests were available.
- The verdict: `clean` (no unresolved critical) or "N critical issue(s)".
- Findings in the order returned (already sorted by severity).
  Per finding: `[severity]` `file:line` — `title`, then the `detail`.
  Prefix `possible:` for findings flagged `possible`, and name the `criterion` for spec findings.
- If no findings survived, say so.

## 7. If `--comment`: post to the PR

Post one comment with `gh pr comment <prNumber> [--repo <owner/repo>] --body <body>`, in the house PR-review format:

- Heading `### Code review`, then `Found N issue(s):` (or `No issues found.`).
- Each issue: `- **[severity]** <title> — <detail>` with a permalink from the head SHA, `https://github.com/<repo>/blob/<headSha>/<file>#L<line>` (add `-L<endLine>` when it differs).
  Spec findings cite the criterion.
- Consider posting only `major` and above to avoid nit-spam, and mention in the terminal report if you filtered any out.
- Footer: `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.

## 8. Tear down the worktree (always)

```bash
git worktree remove --force "$WT" 2>/dev/null || true
```

Run this whether the review passed, found issues or errored, then confirm to the user that `git worktree list` shows no `pr-review-*`.
