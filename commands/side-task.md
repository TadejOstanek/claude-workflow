---
description: Fork a worktree off the latest origin/main, implement a small change there, and open a PR - without touching the current working tree or running lint/tests. Standalone; no workflow state.
argument-hint: <description of the change>
---

# /workflow:side-task

For a small change made in parallel with bigger work in the current worktree, which this command leaves untouched.

Input: `$ARGUMENTS`, free text describing the change.
If missing, ask what to implement.

## 1. Fork a worktree from latest origin/main

```bash
REPO_ROOT=$(git rev-parse --show-toplevel)
USERNAME=$(git config user.name)   # fallback: gh api user --jq '.login'
git fetch origin main
SLUG=<slugified description, lowercase, hyphenated>
BRANCH="$USERNAME/$SLUG"
WT="$REPO_ROOT/.claude/worktrees/side-task-$SLUG"
git worktree add -b "$BRANCH" "$WT" origin/main
```

## 2. Implement inside the worktree

Make all edits inside `$WT`; don't switch branches or touch files in the current worktree.
Don't run linters, type-checkers or tests; they're out of scope for this command.

## 3. Commit

One atomic commit inside the worktree, with a message that explains why.

## 4. Open the PR

From inside the worktree, apply the repo's own `.claude/skills/creating-pull-requests/SKILL.md` if it has one, otherwise run `/workflow:creating-pull-requests`.

## 5. Clean up

On success, run `git worktree remove --force "$WT"` and report the PR URL.
On failure at any step, stop, report what happened, and leave the worktree in place so the work isn't lost.
