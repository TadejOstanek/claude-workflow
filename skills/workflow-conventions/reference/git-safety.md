# Git safety (workflow-conventions reference)

Read this when your stage relies on the current checkout, provisions a change's branch or guards the protected paths, which today is `/workflow:build` and `/workflow:atdd-cycle`.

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

## Protected paths (acceptance changes)

The protected paths hold the test cases people wrote, which no agent may change.
Read `permissions.deny` in the repo's `.claude/settings.json` and `.claude/settings.local.json`, take the patterns of every `Edit(...)` and `Write(...)` rule, and turn each into a git pathspec `:(glob)<pattern>`.
If there are none, tell the user that nothing will check that the test cases stay untouched, and ask whether to go on.

Before spawning any agent, stage what the user wrote there with `git -C <workdir> add -- <pathspecs>`.
The index then holds their version, so this check prints nothing unless an agent touched a protected path:
```bash
git -C <workdir> diff --name-only -- <pathspecs>; git -C <workdir> ls-files -o --exclude-standard -- <pathspecs>
```
To check a stretch of work that commits, such as the review, note `git rev-parse HEAD` first and afterwards run `git -C <workdir> diff <noted sha> -- <pathspecs>` along with the `ls-files` line.
