# Epic planning (architectural-design reference)

Use this for epic planning, when `mode:"epic"` and `epic.architecture` isn't `"done"` yet.

## Change breakdown approach
Split the work into changes, one PR each.
A change is independent if it can run in a fresh session needing only this architecture doc and the outputs of prior sequential changes.
Each change runs the full pipeline from its `/workflow:propose` on.
- Tidy-first: refactors that make the work easier, as initial sequential changes.
- Feature: the work itself, each marked independent, parallel or sequential.
- Tidy-after: cleanup enabled once the feature lands, as final changes.

Agree each change's spec kind (`spec` in the state reference) as part of the breakdown.
When the repo has an acceptance-test suite (look through the available skills for one about acceptance tests, and for an acceptance-test directory), a change with behaviour a user can observe is `acceptance`.
Tidy-first and tidy-after changes, and anything else with no behaviour a user can observe, are `doc`.

## Procedure
1. Resolve the active workflow from `state.json` (expects `mode:"epic"`).
   The epic intent is the feature `title`/description.
2. If `architecture.md` already exists, read it and any later-stage files first to learn why, then refine.
3. Run the stage interactively per the skill, and agree the change breakdown.
   Ask the user about docs to write and where they live.
4. Write `.workflow/<feature>/architecture.md` per the skill, ending with a `## GATE`.
5. Update `state.json`:
   - set `epic.architecture="done"`, and `currentStage="propose"` for the first change;
   - populate `changes[]` from the breakdown per the conventions schema, each with its `slug` (`<NN>-<name>`), `type`, `spec`, `order`, `depends_on`, and `models` seeded from `config/default-models.json`;
   - set all of a change's stages `pending` except `architecture:"na"` (the epic decides the data model) and `design:"na"` for an `acceptance` change;
   - create each change folder `.workflow/<feature>/<NN>-<slug>/`.

## Output: `architecture.md` (epic)
On top of the shared output, include the epic intent (why and what, since there is no separate epic spec) and the change breakdown with type, order and dependencies per change.

## Next steps
Per change, run `/workflow:propose` then `/workflow:design`.
A complex change can opt into its own architecture step by setting its `architecture` stage to `pending` and running `/workflow:arch <change>`.
