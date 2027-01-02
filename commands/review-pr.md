---
description: Review a GitHub PR along dimensions you choose (spec-satisfaction, correctness, conventions, testing, security, plus one per matching repo guide), each reviewed against the repo's own guides where they exist, then adversarially verified. Terminal report by default; --comment posts to the PR. Standalone; no workflow state.
argument-hint: <PR link or number> [--comment]
---

# /workflow:review-pr

Review a coworker's pull request along dimensions you choose, with special attention to whether the code satisfies its spec and follows the repo's own review guides.
A dimension is a lens on the diff, and it can carry guides: the repo's own rules for that lens.
The generic dimensions are spec-satisfaction, correctness, conventions, testing and security.
The repo's guides (skills, `.claude/review-guides/`, ADRs, as they are on the PR branch) either attach to one of those or add a dimension of their own, such as acceptance-tests, concurrency or readability.
Each guide belongs to one dimension.
A guide the PR changes is applied as changed and flagged in the report, so a human checks the change by hand.
A routing step proposes the dimensions for this PR, you pick which to run, and only then does the review fan out.
The spec is assembled from any doc or markdown files the PR changed, its description, the Shortcut stories it links, and anything the user pastes.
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

Capture `prNumber`, `title`, `url`, `baseRef` (= `origin/<baseRefName>` once step 3 has fetched it; don't assume `main`), `headSha` (= `headRefOid`, for `--comment` permalinks), `repo` (owner/repo of the base), and `prBody` (= `body`).
If the PR can't be resolved, stop with the error.
A human asked for this review, so don't skip drafts or trivial PRs; if it's closed or merged, note it and proceed.

## 3. Check out the PR into an isolated worktree

This gives the review agents the PR's files locally without disturbing the current branch or working tree.

```bash
REPO_ROOT=$(git rev-parse --show-toplevel)
WT="$REPO_ROOT/.claude/worktrees/pr-review-<prNumber>"
git worktree remove --force "$WT" 2>/dev/null || true      # clear any stale one
git fetch origin "<baseRef>"                                # the diff is taken against the base, so it must be current
git worktree add --detach "$WT" "origin/<baseRef>"
git -C "$WT" fetch origin "pull/<prNumber>/head"            # resolves on origin even for fork PRs
git -C "$WT" checkout FETCH_HEAD
```

If `git worktree add` fails, use a `mktemp -d` path instead.
Step 10 removes the worktree on every exit path.

## 4. Route the repo's guides

Spawn one `workflow:pr-reviewer` agent (the Agent tool) with this prompt, filling in the placeholders:

> Route this review. PR #<prNumber> "<title>" is checked out at <worktree>, base `<baseRef>`.
> Its changeset is `git -C <worktree> diff <baseRef>...HEAD`.
> Find the repo's review guides and decide which apply to this PR.
> Reply with only a JSON object `{"plan": [{"dimension", "guides", "why"}], "skipped": [{"path", "why"}]}`.

Parse the reply.
If it isn't valid JSON or the agent fails, continue with an empty plan, and say so in the report.
The plan then holds only the generic dimensions, with no guides.

## 5. Assemble the spec and flag changed guides (inside the worktree)

- List the changed files with the three-dot diff, which matches GitHub: `git -C "$WT" diff --name-only "<baseRef>...HEAD"`.
- Flag the changed guides, without any agent.
  A changed file is a guide if it is a path the router returned in `plan` or `skipped`, or it matches `CLAUDE.md`, `AGENTS.md`, `.claude/**`, `**/review-guides/**` or `docs/adr/**`.
  Keep the result as `changedGuides`.
  The review applies these guides as changed, and the flag is how a human knows to check the changes themselves.
- Every other changed `*.md` file counts as a spec source; collect their absolute paths as `specDocs`.
  A changed guide is never a spec source.
  `pr-reviewer` reads them itself in its spec audit.
- `prBody` from step 2 is another source (may be empty).
- Linked Shortcut stories are another.
  Look for story references in the PR body, the title and the head branch name: an `app.shortcut.com/.../story/<id>` link, `sc-<id>`, `[sc-<id>]` or `#<id>`.
  Read each story (read-only) with the `short` CLI, through the Shortcut skill when one is available, and capture its title, description, acceptance criteria and tasks as `storySpecs`, as `{ "id", "url", "text" }` entries.
  If `short` isn't installed or signed in, or a story can't be read, say so in one line and carry on without it.
  Don't follow links between stories, and don't write anything to Shortcut.
- If no story could be read, ask the user once: "Do you have the acceptance criteria / spec from the story for this PR? Paste it in, or say no to skip."
  Capture the answer as `userSpec` (`null` if they decline).
- The spec dimension runs if any of `specDocs`, `prBody`, `storySpecs`, `userSpec` is non-empty, and is reported N/A otherwise.
- Optionally detect a test command per `${CLAUDE_PLUGIN_ROOT}/skills/workflow-conventions/reference/test-runner-detection.md`, scanning the worktree, or pass `null`.
  Don't block on it.

## 6. Choose the dimensions (ask the user, before anything else runs)

Show the routing plan first: each dimension with its guides and why, then the `skipped` guides.
If `changedGuides` is non-empty, flag it here: the PR changes those guides, the review applies them as changed, and a human should check those changes themselves.

Then ask with `AskUserQuestion`, and put nothing in the Workflow call that wasn't chosen:

- A multi-select, "Which general dimensions should I review against?", with correctness, conventions, testing and security.
  The description of each lists the guides the plan attached to it, or says "generic, no repo guide", and gives the router's reason when it suggested dropping one.
- A single-select, "Should I check the spec?", only if step 5 found spec material.
  The description names the sources: the stories, the PR description, the spec docs, the pasted text.
- A multi-select, "Which repo-guide dimensions should I add?", with one option per plan dimension that isn't one of the generic four, and its guides in the description.
  Skip it when there are none.
  If there are more than four, offer the four with the most changed-file matches and mention the rest in the question.

Mark spec, correctness, any dimension the router attached guides to, and every guide dimension "(Recommended)".
If the user picks nothing at all, stop and tear down.

## 7. Launch the Workflow (synchronous)

Call the Workflow tool with `name: "workflow:pr-review"`, `run_in_background: false`, and these `args` (the script reads these exact keys):

```json
{
  "prNumber": <number>, "title": "<title>", "url": "<url>",
  "workdir": "<abs worktree path>", "baseRef": "<PR base branch>",
  "headSha": "<headRefOid>", "repo": "<owner/repo>",
  "specDocs": [ "<abs path>", "..." ], "prBody": "<PR description or empty string>",
  "storySpecs": [ { "id": "<sc-id>", "url": "<story url>", "text": "<title, description, acceptance criteria, tasks>" } ],
  "userSpec": "<pasted text or null>",
  "runSpec": <true if spec-satisfaction was chosen, else false>,
  "plan": [ { "dimension": "<chosen>", "guides": ["<path>", "..."], "why": "<from the plan>" } ],
  "skippedGuides": [ { "path": "<path>", "why": "<reason>" } ],
  "testCmd": "<detected or null>",
  "model": "<--model value or null>"
}
```

`plan` holds only the dimensions the user chose, each with the guides the router attached.
A chosen generic dimension that the router attached no guide to goes in with `"guides": []`.

The script runs the finders, verifies each finding adversarially, dedups, and returns the review result (see its `return`).

## 8. Print the terminal report (always)

- A header with the PR title and url, whether the spec dimension ran (and against what: N docs, the PR description, N stories, user-provided text) or was N/A, and whether tests were available.
- The dimensions that ran, one line each with the guides it reviewed against (`plan`).
  A generic dimension with no guide is generic review, and the line should say so.
  Also name the dimensions the user left out, and the guides considered and not applied (`skippedGuides`).
- If `changedGuides` is non-empty, flag it near the top: the PR changes those guides, the review applied them as changed, and a human should check those changes by hand.
- The verdict: `clean` (no unresolved critical) or "N critical issue(s)".
- Findings in the order returned (already sorted by severity).
  Per finding: `[severity]` `file:line` — `title`, then the `detail`.
  Prefix `possible:` for findings flagged `possible`, name the `criterion` for spec findings, and name the `rule` (guide path and rule) for guide findings.
- If no findings survived, say so.

## 9. If `--comment`: post to the PR

Post one comment with `gh pr comment <prNumber> [--repo <owner/repo>] --body <body>`, in the house PR-review format:

- Heading `### Code review`, then `Found N issue(s):` (or `No issues found.`).
- Each issue: `- **[severity]** <title> — <detail>` with a permalink from the head SHA, `https://github.com/<repo>/blob/<headSha>/<file>#L<line>` (add `-L<endLine>` when it differs).
  Spec findings cite the criterion, and guide findings cite the rule.
- Consider posting only `major` and above to avoid nit-spam, and mention in the terminal report if you filtered any out.
- Footer: `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.

## 10. Tear down the worktree (always)

```bash
git worktree remove --force "$WT" 2>/dev/null || true
```

Run this whether the review passed, found issues or errored, then confirm to the user that `git worktree list` shows no `pr-review-*`.
