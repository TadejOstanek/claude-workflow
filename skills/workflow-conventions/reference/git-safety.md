# Git safety (workflow-conventions reference)

Read this when your stage relies on the current checkout or provisions a change's branch, which today is only `/workflow:build`.

## Checkout safety

The workflow uses no worktrees, so every git command runs against whatever is checked out in the repo root.
Before creating the branch or launching anything, check two things:
- The working tree is clean (`git status --porcelain` is empty), so no other change's uncommitted work rides along onto this branch.
  For an acceptance change, the user's uncommitted test cases and domain-language stubs for the scenarios being built don't count, because a person writes them before the cycle that builds them.
- The checkout is on `main` (before this change has a branch) or on this change's own `branch`, and not on another branch, which usually means another change owns the checkout.

If either fails, tell the user what's checked out and what this change needs, and wait for them to sort it out.
Don't work around it with a worktree or by switching branches over their work.

## Branch provisioning

Each change gets its own branch, created once by `/workflow:build` before anything is built.
Earlier stages write their files onto whatever is checked out.

If the change already has a `branch` in `state.json`, reuse it, together with its `ticket`.
Otherwise, once checkout safety passes on `main`, ask for the ticket number, derive `{username}/sc-{ticket}/{description}` (username from `git config user.name` or `gh api user --jq .login`), and run `git checkout -b <branch> main`.
That carries the uncommitted spec and design files along, since it's the same working tree.
Record `ticket` and `branch` on the change in `state.json`.
