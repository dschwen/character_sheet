# Data-driven character creation and campaign play

Character storage is shared by account. Character creation begins by choosing a system. The same switcher and library show characters for all installed systems and open the appropriate sheet. JSON imports carry their system in the document, so they open in the right editor.

## Current implementation

**Audit update, 2026-12-19.** [Six findings](audits/system-specific-code-2026-12-19.md) remain open.
The game packages share the character engine and renderers. Step 1 remains open until the host
can run [Blades in the Dark SRD](blades-in-the-dark-plan.md) from package data. See the [acceptance checks](#next-steps).

- D&D 5e (2024), DC20 Beta 0.10 and [GUMSHOE SRD](gumshoe-plan.md) each install one release of their rules. Characters and campaigns made before these releases are not supported.
- All three systems run on one engine. Each package supplies formulas, a sheet program and guided forms. Every character uses `{system, edition, schemaVersion, id, name, build, state}`. Each package validates its own build and state. A save cannot change a character’s system.
- Browser drafts, server revisions, authentication, the character library, and dice rendering are shared.
- Campaign creation offers all three systems. GUMSHOE uses server-resolved d6 rolls and pool updates without an initiative tracker. Each campaign stores the system, edition, package version and rules digest. The library filters assignments by compatibility, and the same boundary applies to server imports and edits.
- Packages can supply roster panels using the shared formula interpreter and [panel schemas](../packages/system-workflows/roster.mjs). GUMSHOE defines investigative coverage and labels for a case board in [roster.json](../packages/content-gumshoe-srd/roster.json). That presentation file sits outside character rules pins. The server enforces [board permissions](multiplayer-plan.md#campaign-boards-and-coverage) independently of the package.
- DC20 campaigns support shared rosters, downloads, revision-checked editing and shared dice. The [encounter definition](../packages/content-dc20-0.10/campaign.json) supplies the Encounter DC field, party threshold, turn policy, initiative check and end-of-turn resource action. The same file defines one-use initiative benefits. The command runner spends outgoing benefits when their roll is saved and tracks when the GM resolves the first incoming attack.
- The campaign command runner now applies D&D Bless, recorded initiative, GM encounter operations, and DC20 resource actions. It validates actors, targets and revisions under the campaign's pinned rules, and commits changes with a retry receipt. DC20 sheets supply the resource actions from their package. D&D initiative still reports the result of the player's animated roll.

## Target architecture

Install versioned **system packages** that describe creation, character sheets, play actions, and encounters. Build the mandatory system picker from installed package metadata. UI components select renderers by field, block, and action type. A package registers data and rule bindings that return typed models. A new rule binding supplies evaluated values or transitions through that contract without importing React or supplying a component. The campaign host validates and commits those transitions. The release gate is that a package using supported mechanics can add or change those workflows through data alone.

| Package data              | What it describes                                                                                                                                             |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Manifest and catalog      | System ID, edition, package version, rules language version, localized labels, source references, and entities such as classes, ancestries, spells, or items. |
| Character fields          | Typed inputs, persisted choices and mutable state, derived facts and their formulas, and resource capacity and recovery rules.                                |
| Creation and sheet layout | Ordered steps, groups and headings, input types, catalog queries, help, visibility, readouts and action placement.                                            |
| Play actions and effects  | Availability, inputs, targets, costs, dice, outcomes, state changes, source, stacking, and expiry.                                                            |
| Encounter workflow        | Setup fields, phases, allowed transitions, initiative policy, turn and round events, and the rules that react to them.                                        |

Reuse the typed expressions, predicates, source references and calculation traces in the existing rules packages. Extend their neutral subset with the operators needed by both systems. Compile authored content into validated JSON before publication. Check cross-references, operand types, form dependencies, and supported operations at build time. Evaluate with bounded expressions, declared inputs, and typed operations. A package supplies data and localized messages. The host supplies the interpreter, renderer, allowed state operations, and permissions. A missing mechanic becomes a shared primitive when it can be reused, or an explicitly manual step with a result the GM can record.

### Generate creation and sheets

1. A workflow lists its steps with named fields and an ordered layout. Shared widgets render text and numeric fields, single or multiple choices, point allocations, and readouts. A widget is selected by input type. A package can tune its labels, constraints, and presentation using supported layout options.
2. Choices use catalog queries and predicates. Selecting a class can change the source or count of eligible options. A point allocation widget can show the available budget and which choices consume it. D&D ability scores and DC20 attributes can use the same widget with different bounds, costs, and arrays. Dependent choices are revalidated when their inputs change. Invalid downstream choices are flagged for review and omitted from the derived build until corrected.
3. The interpreter produces eligibility, stable validation messages keyed to fields, and a derived preview. The browser uses these while editing. The server validates the same package and facts when it creates or saves a character. Store stable choice IDs, class or level-up history where applicable, and mutable state. Recompute derived values from the exact package version and expose their calculation traces.
4. The sheet uses the same field definitions with package-defined sections for readouts, resource editors and action buttons. An action button opens the same generated form used for creation fields. Ownership, autosave, drafts, navigation, and the dice animation remain common services.

### Generate campaign play

- **Bind a campaign to a system package.** At campaign creation, choose a system and version. Pin an immutable digest of the package and its compatible runtime semantics. The roster and assignment API check compatibility. Keep the existing D&D pins resolvable and require an explicit upgrade preview before moving a campaign to a newer package. Keep older package artifacts available so campaigns survive a deployment.
- **Use one command contract.** Send an action ID, actor, typed input values, targets, request ID, and expected revisions for the encounter and participating sheets. The server verifies membership, authority over the acting character, target membership in the same campaign, and the rules pin. It resolves the action from that package and checks which targets are eligible. Packages may narrow who can use an action within host-enforced roles, such as GM-only. A rules action uses server-resolved randomness, with explicit GM-entered results for table adjudication. Freeform shared dice can retain their own workflow.
- **Commit the whole result.** The interpreter proposes typed operations such as spending a resource, restoring health, adding an effect, or advancing the encounter. The server validates and commits changes, rolls, events, and the receipt in one transaction. A repeat of a committed request returns its receipt even if revisions have moved. A different command with a stale revision fails without spending resources. Sheets update after commit through the existing event stream and reconnect fallback.
- **Build encounters from phases and policies.** Render the form fields and controls available in the current phase. D&D can keep a descending initiative queue, GM overrides, and its round clock. The DC20 package can declare Encounter DC, resolve individual initiative outcomes, and use alternate team slots with GM assignment. Treat actor ordering and alternating slots as reusable turn policies. Emit shared events such as turn ended, round advanced, and encounter ended. The package specifies which events refresh resources or expire an effect.
- **Represent cross-sheet effects by source.** The package defines what changes, how long it lasts, and how it stacks. The runtime stores one effect instance per application, linked to the originating action or sustaining effect. Bless is a migration fixture: inputs describe slot and recipients, a formula gives the target cap, a cost spends a slot, and an effect contributes a die to eligible rolls. Ending the source removes its recipient effects. Range or component checks can use an explicit confirmation when the application lacks the table context.

### Example package records

This proposed excerpt shows how character creation and encounter setup can share the same vocabulary. The initial creation schema uses the layout and field definitions in the linked DC20 package. The encounter records below illustrate planned work.

```json
{
  "creationStep": {
    "id": "identity",
    "fields": [
      { "id": "ancestries", "type": "choice", "from": "ancestry", "min": 1, "max": 2 },
      { "id": "class", "type": "choice", "from": "class", "min": 1, "max": 1 }
    ]
  },
  "encounterSetup": {
    "fields": [
      { "id": "encounterDc", "type": "integer", "label": "Encounter DC", "required": true }
    ]
  },
  "initiativeRoll": {
    "dice": "d20",
    "modifier": {
      "kind": "add",
      "args": [
        { "kind": "ref", "path": "stats.combatMastery" },
        { "kind": "ref", "path": "stats.agility" }
      ]
    },
    "difficulty": { "kind": "ref", "path": "encounter.encounterDc" }
  }
}
```

## DC20 Beta 0.10 coverage

Reference the supplied _DC20 RPG 0.10 Beta v1.0_ PDF. The implementation uses its rule mechanics and original UI wording. The PDF stays outside the web export.

| Area               | Implemented                                                                                                                                                                           | PDF pages                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Level-one creation | Point buy, standard array, one or two ancestry names, all 13 base class choices, background skill, trade and language selections and point conversions                                | 11, 15, 19–23, 151–154, 163–164, 177–223   |
| Level 2            | All 13 class HP gains, feature references, character paths, five general talents, seven class talents, Novice Multiclass, new spells and maneuvers                                    | 52–58, 68–114, 154–161, 178–223            |
| Level 3            | All 13 class tables, 26 class-specific subclasses and Paragon, attribute and mastery points, Combat Mastery, spell and maneuver choices                                               | 154–161, 169, 178–224                      |
| Level 4            | Class HP, another path, general and class talents, repeat limits, Novice and Adept Multiclass, two ancestry points                                                                    | 154–161, 178–223                           |
| Derived sheet      | Prime modifier, combat mastery, class HP and resources, PD, AD, save DC, initiative, speed, jump, Death’s Door threshold and editable damage reduction                                | 12, 23–28, 34–38, 41–42, 115, class tables |
| Play               | Flat attribute and skill checks, attribute saves, attack, martial, spell and initiative checks, stacked advantage or disadvantage, critical dice, temporary HP, Death Saves and rests | 24–32, 35, 41–42, 115–116, 146             |
| Storage            | Browser sheets, account synchronization, revision-aware autosave, edit and delete, JSON export and import                                                                             | Application behavior                       |

The DC20 [sheet program](../packages/content-dc20-0.10/sheet/index.mjs) groups the rules into Overview, Combat, Spellcasting, Inventory and Conditions. It draws attribute cards and mastery rows with the same blocks as D&D, and every check reads the rules' evaluation. Combat surfaces die rolls and resources alongside the campaign encounter tracker. Spellcasting provides the spell check, Save DC, class-table spell count and AP and Mana inputs. It also displays the Cleric’s learned spells and resolves two targeted healing spells.

The character creation examples and class tables disagree on some base values. Use the class tables for class HP, mana and stamina. Use the general formulas for checks and defenses. Class and ancestry features, equipment, spells and maneuvers can be recorded in notes. Numeric ancestry, class, or equipment adjustments can be entered separately where the sheet exposes a corresponding bonus.

## Migration and release gates

| Order | Deliverable                                                                                                                                                                                                                                                                                                                  | Acceptance check                                                                                                                                                                                                                                                                                                      |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Introduce the package manifest, catalog, creation workflow and fact validation. Use a single creation renderer for DC20 and D&D. Project the existing D&D catalog and draft rules into the form model so all supported choices remain available.                                                                             | Both systems open the same dialog with package-defined steps and shared fields. The DC20 workflow and D&D fixture exercise JSON validation. The live D&D adapter uses the SRD catalog, builder validation, and derived character preview. Existing DC20 saves round-trip with the same choices, HP and resources.     |
| 2     | Generate character sheets and actions. Convert DC20 checks and resource actions plus a D&D spell-slot and effect workflow first. Migrate remaining existing controls as equivalent package definitions become available.                                                                                                     | Both sheets display their expected stats and offer valid actions from their package. Editing a formula or recovery rule changes the preview and committed result consistently. Keyboard input and validation work on desktop and narrow viewports.                                                                    |
| 3     | Choose the campaign system from the package registry. Require explicit identity and an exact campaign pin. Reject unsupported documents.                                                                                                                                                                                     |
| 4     | Move initiative and cross-sheet effects to the generic command runner. Encode existing D&D initiative, Bless and timer behavior, then DC20 encounter setup and initiative from the beta’s combat rules, pp. 115–118. Convert the optional out-of-combat round control to a package-described action.                         | Two players and a GM see the same encounter after reconnecting. A D&D roll enters the sorted tracker once and accepts GM override. A DC20 party check selects the starting side, slots alternate and the package refreshes AP at the declared point. A repeat cast spends once and expiry removes the correct source. |
| 5     | Complete the supported DC20 level-one catalogs and extend progression within the shared contract. Encode ancestry trait budgets, class options and paths, equipment, spells and maneuvers, rolled attributes, talents, and source-specific grants. Audit the beta’s class tables and changelog against each published slice. | The package has source-linked rules and fixtures for supported options. Tests cover invalid selections, resource and action transitions, and explicit manual adjudication for rules outside automated coverage.                                                                                                       |

All three packages use the same [creation renderer](../apps/web/src/components/creation-form.tsx) for step navigation, choices, input controls, review, and validation feedback. The [D&D forms](../packages/content-srd-5.2.1/creation/index.mjs) and the [DC20 forms](../packages/content-dc20-0.10/creation/index.mjs) are both package data. D&D level-up comes from the same data. Changing the D&D forms leaves campaign pins intact.

The system picker opens a single [creation dialog](../apps/web/src/components/creation-dialog.tsx). A [sheet binding](../apps/web/src/lib/declared-sheet.ts) supplies the package's sheet program, views, and state changes to the generic character-sheet route. Every package specifies its own navigation and shares the character switcher. The pinned rules package supplies action metadata, eligible targets, and available resource choices to the shared action form. D&D [Bless](../packages/content-srd-5.2.1/targeted-actions.json) and DC20 [Heal](../packages/content-dc20-0.10/rules/targeted.json) use the same form and command runner.

All three games open the shared sheet renderer from browser and campaign routes. Sheet layout records place common blocks for checks, commands, fields, facts, and results. The [D&D sheet](../packages/content-srd-5.2.1/sheet/index.mjs) is package data that calls the rules engine for evaluation and state transitions. The legacy D&D React screens and the sheet modules that replaced them have been removed from the workspace. The campaign tracker and combat announcement use shared renderers. Initiative policies supply visible controls, field options, turn lists, and command parameters from the encounter definition and state. Validate play, advancement, and persistence against the shared entry points before deploying the cutover.

The DC20 creation, sheet, membership and team encounter slices run in the application. The [D&D creation fixture](../packages/test-fixtures/system-workflows/dnd5e-level-one.json) and [D&D sheet fixture](../packages/test-fixtures/system-workflows/dnd5e-sheet.json) exercise their shared renderers and evaluators. A campaign can edit sheets with the matching installed bundle and download them if that bundle is unavailable. DC20 campaigns support roster editing, encounters, one-use initiative benefits and delayed initiative.

DC20 includes the base Heal cast from beta page 100. The [command runner](../apps/web/scripts/campaign-commands.mjs) spends 1 AP and 1 MP, rolls the Spell Check, caps restored HP at the recipient’s maximum, and records the roll in one transaction. The committing server notifies both sheets through the campaign event stream. Players confirm their ability to act and a living target within five spaces because the sheet does not track positions. Enhancements, situational modifiers, and critical-failure conditions remain table adjudications.

[Mass Heal](../packages/content-dc20-0.10/rules/targeted.json) comes from beta page 102. Its declaration spends 2 AP and 1 MP and applies one Spell Check’s result to every selected recipient in a declared two-space-diameter sphere. Every participating revision is checked before the server spends points or restores HP.

The [Cleric spell loadout](../packages/content-dc20-0.10/rules/catalogs.json) uses the Divine spell list and the starting allotment on beta pages 68–114 and 187. The builder validates four distinct spells and the generated sheet lists each selection. Heal and Mass Heal open the shared targeting dialog from their spell rows. Both the action options and the committing server command check the saved loadout. The remaining Divine spells can be learned and resolved at the table.

Players can add spell choices in Edit character. Classes without a spell loadout can resolve spells at the table.

The [equipment catalog and starting kits](../packages/content-dc20-0.10/rules/gear.json) supply choices in the shared builder for all 13 classes. Open **Inventory** to add items, change quantities, wear or remove armor, hold or stow items, and choose which of two held shields supplies defense bonuses. Editing a character preserves the inventory.

From **Combat → Equipment**, a player can attack with a held weapon against a table-supplied PD. The rules spend 1 AP and compute hit, damage, Impact, and critical outcomes. In a campaign, the server validates the turn and held weapon, then commits the roll and AP together. The table supplies situational modifiers, adjudicates range and effects such as Exposed, and applies damage to the target.

The [Cleric Order](../packages/content-dc20-0.10/rules/build.json) comes from beta page 188. A Cleric chooses an Elemental or Mystical damage type and two domains. Magic can repeat and increases maximum Mana, grants a spell, and expands regular spell choices by its selected [tag](../packages/content-dc20-0.10/rules/catalogs.json). Knowledge adds two Skill Points and removes the point normally spent raising a Knowledge Trade’s mastery limit to Adept. War and Peace grant training and an Attack or Defense Maneuver respectively. Peace unlocks heavy armor and shields, including their defense and Speed adjustments.

The sheet presents the selected domains and their other benefits for use at the table, including reactions, aura effects, damage reduction and resistance, Darkvision and maneuvers. Higher-level Cleric features are tracked in Step 4.4.

These rules also apply to play and editing:

- Stamina refills when combat ends, after a Short Rest, and on a Long Rest (beta page 42).
- Heal and Mass Heal reject a target at or below its Death Threshold or with six stacks of Exhaustion (pp. 35, 142).
- A weapon attack, Heal, or Mass Heal outside the character’s turn must be declared as a Reaction or Held Action. A Held Action spends no more AP because the player paid when declaring it (page 46).
- A weapon attack can spend the selected initiative benefits. The Heal and Mass Heal dialog does not apply them.
- Editing a build keeps the points already spent when a maximum changes, so a new class starts with its resources available.
- A skill can reach Adept for three Skill Points in total and a +4 bonus (page 21).

## Next steps: one engine for every system

Every system runs on the same rules runtime, sheet runtime, form runtime and character document.
The [browser registry](../apps/web/src/lib/installed-packages.mjs) lists the installed manifests by hand. Docker maintains a second list.
Keep behavior in the packages. Check every system in the full browser suite before deployment.

| Step                         | Deliverable                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Acceptance check                                                                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. A generic host            | Use one declarative inventory for the browser, server, CLI and Docker. Packages choose their views, checks, action handlers and encounter policies. The host supplies reusable operations, persistence and permissions.                                                                                                                                                                                                                                                  | Install Blades in the Dark SRD through data alone. Verify the [audit checks](#next-steps) and both existing games.                                              |
| 2. DC20 on the shared engine | Rewrite DC20 as a new release in the shared formats: `rules/` with evaluation steps and transitions in formulas (facts, resources, checks, attacks, Heal and Mass Heal, rests, encounter actions), a `sheet/` program with frame, views, blocks and commands, and guided creation forms. Then delete the second engine: expression trees, `sheet.mjs`, `attacks.mjs`, `creation.mjs`, `system-content.ts`, the `readouts` header and the server's `legacyCombat` branch. | DC20 gives the same results as its recorded release snapshots, its header and controls are D&D's, and its campaign commands run through the transition runtime. |
| 3. One character document    | Store every character as `{system, edition, schemaVersion, id, name, build, state}`, with the shapes of `build` and `state` declared by the package. D&D's fields leave the shared model.                                                                                                                                                                                                                                                                                | Import, export, browser storage, account sync and campaign saves validate through the package. A schema change in a package needs no code change.               |
| 4. DC20 content              | Reuse D&D's features: conditions, status cards, ongoing effects, rests, inventory with the equipment catalog, the level-up form and feature actions. Then add level 2 and later, talents, class features and paths for all 13 classes, ancestry traits, maneuvers, the full spell lists and Death's Door, checked against the beta PDF.                                                                                                                                  | Each slice has source-linked rules, unit tests and a browser test, like the D&D levels.                                                                         |

Progress on step 1: `rules-core` opens any package's rules, and the browser, server and command-line tool find D&D through its [manifest](../packages/content-srd-5.2.1/index.mjs) instead of importing its files. Sheets and forms use the generic verbs.

The campaign server loads every package on the shared engine the same way. A package's [`campaign.json`](../packages/content-srd-5.2.1/campaign.json) declares what the server does for it:

- `encounter.type`: `descending-initiative` turns on the initiative and encounter commands; DC20's `alternating-teams` turns on team turns.
- `effectTimers`: the rules that list a character's timed effects (`effects`), give an effect's length in rounds (`duration`) and end expired effects (`expire`).
- `sharedCasts`: the rules for spells cast on other campaign characters: the choices, the cast, whether the caster still sustains it, and the caster's state when they stop.

The campaign manifest tells the server which rules to call. Step 2 brought DC20 into the same format.

Progress on step 2, in six slices:

1. Done. The engine no longer assumes D&D's character document; a test wrapper parses it for the D&D tests.
2. Done. DC20's [`rules/`](../packages/content-dc20-0.10/rules/index.mjs) holds its catalogs, character facts, evaluation steps (facts, resources, checks, equipment, recovery updates) and weapon attacks in formulas. A [test](../apps/web/src/lib/dc20-engine.test.ts) checks them against the recorded snapshot of the last old-engine release.
3. Done. DC20's [`sheet/`](../packages/content-dc20-0.10/sheet/index.mjs) program draws the D&D header and controls: value cards, an initiative roll, attribute and skill rows, resource fields with step buttons, recovery, roll options, equipment with attacks, Cleric Order and known spells. The host gained generic effects any sheet can use: `rollAction` (dice resolved by a named rule), `applyUpdate` (a state change the campaign carries out as a command), `chooseBenefits` and `rollWithBenefits` (encounter benefits), and the inputs `hiddenActions` and `availableBenefits`. The campaign server ran DC20 on the old engine until slice 5.
4. Done. DC20's [creation forms](../packages/content-dc20-0.10/creation/index.mjs) are guided forms like D&D's, opened from the system picker and from an "Edit character" quick action. The checks of a build (fields, point budgets, the standard array, distinct spells, Cleric choices) are [rules](../packages/content-dc20-0.10/rules/build.json) that the forms read, so the server can use them too. A Cleric now always has an order, spells and a starting kit; release 11 let older Clerics skip them.
5. Done. DC20 release 12 runs on the shared engine in campaigns too, and release 11 and the old DC20 files are gone. The package's [`campaign.json`](../packages/content-dc20-0.10/campaign.json) names its rules for each server command, and the server code is generic:
   - `sheet` names the evaluation's checks and updates. Initiative, rolls with encounter benefits, rests and the encounter's resource refreshes read them.
   - `rolledActions` are rolls by one character, such as a weapon attack: a rule proposes the roll and its costs, and another turns the dice into the result.
   - `targetedRolls` are one roll that changes other characters, such as Heal and Mass Heal: rules for the caster's choices, each target, the cast and the outcome. They live in [`rules/targeted.json`](../packages/content-dc20-0.10/rules/targeted.json).
   - Every package stores characters in the [shared document shape](../packages/system-workflows/character-document.mjs) (system, edition, schema version, ID, name, build, state); its rules check the build and state when the server or the browser reads one.

   An invalid build is now rejected with status 422 and the rules' messages. The DC20 tests run on the shared engine through a [test helper](../apps/web/src/test/dc20-rules.mts) that builds characters the way the forms do.

6. Done. Removed the second rules engine, its sheet, creation and attack evaluators, old system loader, release patches, `system-content.ts` and both `sheet.json` stubs. The previous cross-system test was removed with that runtime. The [neutral-code test](../apps/web/src/lib/system-neutral-code.test.ts) catches selected names and field references. It cannot establish that host behavior is independent of a game.

### Where things stand (2026-12-19)

The deployment at `2cd788f` includes the shared runtime and character document, steps 4.1–4.3 and advancement through level 4 from step 4.4 (DC20 release 21). Commit `72c7c4a` adds the optional Paragon subclass in release 22. The next DC20 milestone is level 5. The shared host still needs the work below.

**Breaking change.** The repository includes D&D 0.18.0 and DC20 release 22. Spell validation now checks when a Cleric gained access to a Magic domain. A spell learned before its required domain must be replaced. The save format changes introduced through release 19 still apply. Hunters must have two favored terrains, Monks an Iron Palm style and two stances, and Wizards a school and two Arcane spells. Older saves missing these choices fail validation. DC20 requires a saved inventory in `state.loadout` and rejects the former `build.equipment` kit. Cleric spell choices now follow individual spell entries. A saved choice of Blind from the old index must be replaced. The new AP limits also apply to imported characters at zero or negative HP and characters with six stacks of Exhaustion. The shared reader rejects the former D&D document format, including top-level `ruleset`, `metadata` and `loadout`. Old browser saves and campaign pins have no automatic conversion. A pin upgrade validates every character and cannot convert an old character. Back up the database before deployment and use new characters for unsupported saves.

### Step 3 completed

- The [shared reader](../packages/system-workflows/character-document.mjs) checks the identity, parses JSON and evaluates the package. [D&D's document data](../packages/content-srd-5.2.1/rules/document.json) specifies structural constraints and defaults. [Evaluation guards](../packages/content-srd-5.2.1/rules/evaluation.json) check relations such as equipped items referencing inventory. DC20 validates its own resources and build through evaluation. A form preview can evaluate a partial draft.
- D&D keeps settings and overrides in `build` and mutable equipment, inventory, currency, mastery and preparations in `state.loadout`. Rest and spell proposals apply all changes in one state update. A short preparation list that the sheet can correct produces a warning. Excess preparations and invalid choices remain errors.
- The CLI, browser imports, exports, saved sheets, account sync and campaign commands use the same reader. The server returns 400 for malformed documents, 409 for a mismatched campaign system and 422 for package errors. A campaign whose pin is unavailable still offers raw JSON downloads. Storage owns revisions and dates.
- The shared API exposes common evaluation fields. D&D fixture types live under test helpers. The [neutral-code test](../apps/web/src/lib/system-neutral-code.test.ts) checks the host, CLI, rules API, engine and workflow code for system names and direct access to package fields. [Document tests](../apps/web/src/lib/character-document.test.ts) compare local and server validation.
- `campaign.sheet.applyChanges` names the package rule that applies changes to state. Offline updates, encounters, attacks and targeted actions call it. A caster targeting themselves receives costs and benefits together before validation.

### Step 4.1 implemented — conditions and ongoing effects

- DC20 release 15 defines [the 28 conditions](../packages/content-dc20-0.10/rules/conditions.json) from Beta 0.10 pp. 142–145. Each entry in `state.conditions` records its source, stacks and rounds remaining. A duration of zero means manual removal. Overlapping sources expire separately but apply their penalty once. Single conditions reject duplicates. Petrified suspends other conditions and pauses their timers.
- The [sheet data](../packages/content-dc20-0.10/sheet/conditions.json) uses the shared controls, cards and Undo. Checks, saves, weapon attacks, Heal and Mass Heal use adjusted rolls. The rules also adjust movement, maximum and current HP and AP, healing and Save DC. Restoring HP clears Bleeding. A Long Rest clears Doomed.
- Both initiative policies advance the same opt-in campaign clock. The package supplies `campaign.effectTimers` rules for scheduling, expiry and optional turn-end changes. Surprised ends before the affected character refreshes AP. See the [GM controls](multiplayer-plan.md#run-a-dc20-encounter).
- Players apply Bleeding and Burning damage at turn start. Resolve mitigation, automatic failures, visibility, position, movement costs, target-specific effects and Exhaustion recovery at the table. Enter the adjusted values or remove stacks on the sheet.
- [Rules tests](../apps/web/src/lib/dc20-conditions.test.ts), [transaction tests](../apps/web/src/lib/dc20-campaign.test.ts) and [browser tests](../apps/web/e2e/dc20-conditions.spec.mts) cover validation, roll modifiers, condition interactions, timers, live refresh and local play.

### Step 4.2 implemented — inventory and equipment

- DC20 release 16 has 48 weapons, 16 spell focuses, 7 armor sets, 5 shields and 20 trade tools. [Catalog entries and class kits](../packages/content-dc20-0.10/rules/gear.json) use Beta 0.10 pp. 133–140 and the starting equipment tables on pp. 178, 181, 184, 187, 191, 194, 199, 204, 207, 210, 213, 218 and 222. The beta leaves adventuring packs for a later release.
- [Inventory rules](../packages/content-dc20-0.10/rules/inventory.json) store one quantity per catalog ID. Held copies and worn armor stay in that count. Quantities range from 1 to 999. The same evaluation guards validate imported characters, personal saves and campaign sheets. Players can remove spare copies directly. They must stow or doff an equipped copy before removing it.
- The [generated Inventory tab](../packages/content-dc20-0.10/sheet/inventory.json) shows available hands, worn armor, training and bonuses. Changes update PD, AD, Speed, Agility checks and Spell Checks. Weapon attacks use an owned, held item ID. Versatile grips and multi-faceted damage types are validated on the server. Starting choices take account of Cleric domains, Spellblade disciplines and Warlock pacts.
- Resolve ammunition, reloads, draw and stow costs, range, armor timing, damage reduction, situational properties and weapon enhancements at the table. Custom equipment, shield attacks and additional class effects such as bonding a particular pact item remain open.
- [Inventory tests](../apps/web/src/lib/dc20-inventory.test.ts) cover legal starting kits, invalid saves, ownership, two-handed gear, training, shields and stacked effects. [Browser tests](../apps/web/e2e/dc20-inventory.spec.mts) cover the generated controls, Undo, edits and reload. [Campaign tests](../apps/web/src/lib/dc20-campaign.test.ts) verify the saved weapon before spending AP.

### Step 4.3 implemented — rests and Death’s Door

- DC20 release 17 defines [recovery rules](../packages/content-dc20-0.10/rules/recovery.json) and [sheet controls](../packages/content-dc20-0.10/sheet/recovery.json) in package data. Overview and Combat use the same controls. A panel can display several declared blocks.
- Damage consumes temporary HP first. Direct HP edits remain available for corrections. Bloodied and Well-Bloodied use the maximum before temporary changes. Entering Death’s Door adds one Exhaustion and reduces available and maximum AP by three. Healing restores the AP limit while preserving points already spent. Death occurs at the Death Threshold or six Exhaustion (Beta 0.10 pp. 34–35, 142).
- Players roll Death Saves at the start of their turn or every 12 seconds outside combat. The sheet applies Exhaustion, optional Grit for advantage, Bleeding, Unconscious and recovery. Players handle the timing of saves and start-of-turn damage. The sheet does not advance wall-clock timers or enforce one save per turn (pp. 23, 28, 35, 42, 141–143).
- Quick and Short Rests spend Rest Points. A Long Rest can be entered in one go or as two four-hour periods. The first period restores Stamina and refills Rest Points once. Each period of no activity removes one Exhaustion. Two periods of light activity require a Might save. Failure adds one Exhaustion and raises the next DC by five. Completion clears Doomed and temporary HP and restores Mana and Grit. A safe Full Rest also clears Exhaustion and resets the save DC (pp. 42, 146).
- Players record uninterrupted periods and reset the daily allowance of two Short Rests and one Long Rest after 24 hours of game time. The reset discards an unfinished period and keeps the save DC. The campaign clock counts rounds. Rest interruptions, situational adjustments, optional GM benefits and feature-specific recovery remain at the table.
- The shared command runner accepts package-declared inputs in `sheet.inputUpdates`. It evaluates the proposal against the current actor revision, rejects a proposal that needs a roll and blocks downtime actions for encounter participants. A rolled action can supply changes with its result. Only the roll goes into the campaign dice history.
- [Rules tests](../apps/web/src/lib/dc20-recovery.test.ts) cover damage, thresholds, save outcomes, AP, daily limits, recovery after editing and invalid input. [Campaign tests](../apps/web/src/lib/dc20-campaign.test.ts) check timing and server validation. [Browser tests](../apps/web/e2e/dc20-recovery.spec.mts) exercise the generated forms, Undo, local rolls and reload.

### Step 4.4 in progress — advancement

#### Level 2

- The [level-up form](../packages/content-dc20-0.10/creation/advance.json) uses the shared guided form and sheet commands. It requires one path and one eligible talent. Creation starts at level 1. Editing preserves the current level and exposes the same choices. At level 4, the sheet disables further advancement.
- [Advancement data](../packages/content-dc20-0.10/rules/advancement.json) follows the beta progression and path rules on pp. 154–155 and 161 and the class tables on pp. 178, 181, 184, 187, 191, 194, 199, 204, 207, 210, 213, 218 and 222. Barbarian, Champion, Commander, Hunter and Monk gain 2 HP. The other classes gain 1 HP. The adjustment preserves resource expenditure, negative HP, conditions, inventory and rest counters.
- Martial grants weapon training, 1 Stamina and a maneuver. Spellcaster grants focus training, 3 Mana and a spell. Characters without a spell list choose a class list. The form asks for sources or schools where applicable. It enforces spell eligibility and prevents duplicate spell selections. The [catalog](../packages/content-dc20-0.10/rules/catalogs.json) includes attack, defense, grapple and utility maneuvers (pp. 52–58) and 126 spells. Individual entries (pp. 68–114) govern source and school where the index disagrees, including Bind on p. 73 and Command on p. 96.
- Attribute Increase preserves the starting array and applies two points within the cap. Skill Increase adds four points to the existing mastery and conversion budgets. The two expansion talents add training and require their granted choices. Ancestry Increase records four points for use at the table. The sheet shows class features with page references, including the Sorcerer's selected Meta Magic options. Resolve class actions, regeneration triggers, ancestry traits and unautomated spell and maneuver effects at the table.
- DC20 release 19 adds [class features and talents](../packages/content-dc20-0.10/rules/features.json). The form filters Expanded Order, Terrains, Stances, Meta Magic, Disciplines, Boon and Spell School by prerequisite (pp. 156–159). The same rules check imported characters. Additional domains must differ from every other choice. The original pair can still repeat Magic. Each Wizard school needs two distinct Arcane spells, so schools with fewer than two eligible catalog entries are unavailable.
- Novice Multiclass (p. 160) draws from 26 first-level features across 13 classes (pp. 179, 182, 185, 188–189, 192, 195, 200, 205, 208, 211, 214–215, 219 and 223). The picker excludes flavor features and features already owned. The form reuses the class choices for the selected feature, including Iron Palm weapon styles (pp. 135–136) and a one-point focus property for Innate Power (p. 138). Changing talents clears unused choices. The original class and path remain in place.
- The [generated sheet](../packages/content-dc20-0.10/sheet/overview.json) saves one active stance and the current favored terrain when selected. Editing drops selections the character no longer knows. Grassland improves movement anywhere. Forest and Urban grant points only for their listed skills. In a favored terrain, Stealth and Survival gain advantage and the sheet blocks new Surprised conditions. Gazelle affects Speed, jump, Acrobatics and Agility saves. Turtle caps Speed and grants advantage on Might saves, including rest saves. Check bonuses combine with condition and equipment penalties before rolling.
- Players still handle stance timing and costs, conditional damage, resistances, pact equipment and per-turn class actions at the table. New Warrior and Magus disciplines gained during advancement grant maneuver and spell choices. Starting Spellblade maneuver and spell selection remains manual.
- [Advancement tests](../apps/web/src/lib/dc20-advancement.test.ts) exercise all classes, budgets, lists, validation and editing. [Campaign tests](../apps/web/src/lib/dc20-campaign.test.ts) verify learned spells against saved choices. [Browser tests](../apps/web/e2e/dc20-advancement.spec.mts) cover both paths, Expanded Terrains, Novice Multiclass, saved stance and terrain selections, Undo, editing and reload on desktop and narrow screens.

#### Level 3

- [Subclass data](../packages/content-dc20-0.10/rules/subclasses.json) supplies two choices for each class, with feature summaries and page references. The [form](../packages/content-dc20-0.10/creation/advance.json) stores these choices in `build.specialization`. It preserves the level 2 path and talent in `build.advancement`. The editor handles these choices alongside any Paragon talent. Switching subclasses clears choices that no longer apply. Browser and server validation reject inactive fields, options from other classes, duplicate choices and unsupported levels.
- [Paragon](../packages/content-dc20-0.10/rules/paragon.json) is available to all 13 classes on p. 161. Novice Paragon grants a primary class talent, and Jack of one Trade grants one extra trade point. The same talent fields serve levels 2, 3 and 4. The package stores the level 3 talent and its choices in `build.paragon`. Earlier multiclass features cannot unlock a different class’s Paragon talents. Level 4 checks repeat limits and previously chosen options across both earlier levels.
- Changing subclasses removes the Paragon choices and their grants. Expanded Order can grant two domains at each of levels 2, 3 and 4. A new Magic domain can qualify spells from that level onward. The tests cover all eight domain slots, inactive choices in imports, spell eligibility, discipline grants, Meta Magic and Expanded Repertoire. The browser tests switch between Paragon and Hero and verify the saved talent after reload and in the editor.
- Page 154 raises Combat Mastery to 2 and grants one attribute point, one skill point and one trade point. The attribute cap stays at 3. Intelligence increases the skill budget and Might increases HP. The rules preserve spent resources. The class tables on pp. 178, 181, 184, 187, 191, 194, 199, 204, 207, 210, 213, 218 and 222 determine HP, Stamina, Mana and learned abilities. In particular, Spellblade gains 2 HP, 2 Mana and a maneuver. Warlock gains 2 HP, 2 Mana and a spell.
- The package checks known spells, class sources and schools, and subclass spell tags. It includes the Eldritch Psychic and Witch Curse spell choices, Eloquence’s Charm, Sorcerer Meta Magic and language grants, Paladin disciplines, and Spirit Guardian maneuvers. The form also records choices such as damage types, runes and concoction recipes. Draconic origins use p. 169. If Charm is already known, the catalog has no second Charmed spell. The sheet flags that replacement for the GM.
- Players handle conditional combat effects, once-per-rest powers, temporary spells, oath tenets, active rune effects and ancestry traits at the table. The lists check choices recorded on the sheet. Earlier spells and maneuvers recorded only in notes need a manual duplicate check.
- [Rules tests](../apps/web/src/lib/dc20-advancement.test.ts) cover both subclasses for every class, resource deficits, replacement choices, import and editing. [Browser tests](../apps/web/e2e/dc20-advancement.spec.mts) advance a Champion through both levels, choose a mastery and verify the previous level’s feature and spell after reload.

#### Level 4

- DC20 release 21 uses one [path and talent section](../packages/content-dc20-0.10/rules/advancement.json) for levels 2 and 4. The [progression rules](../packages/content-dc20-0.10/rules/progression.json) keep the second set of choices in `build.fourth`. Earlier paths, talents, subclasses and spent resources survive advancement. Page 154 grants two ancestry points. Combat Mastery stays at 2 and the attribute cap stays at 3. HP follows each class table cited above.
- Players can choose either path each time (p. 161). Spellcaster reuses a previous list, source and schools. Martial grants an additional maneuver and Stamina. The generated choices exclude spells and maneuvers already recorded. Changes to the level 4 selection leave the earlier fields intact. Repeated Expanded Order opens only the two new slots during advancement.
- The [talent records](../packages/content-dc20-0.10/rules/features.json) cover all 33 class talents on pp. 156–159. Eligibility accounts for level, class features and prerequisites, including features from another class. Page 155 allows repeats unless prohibited. Martial Expansion, Spellcasting Expansion and Expanded Repertoire are single-use. Repeated choices still need enough distinct options and must respect the attribute cap.
- Novice Multiclass excludes owned first-level features. Adept Multiclass offers one second-level feature, excluding the character’s own. The rules collect Meta Magic choices or a missing Divine Damage type and identify the flavor feature gained for a second feature from another class (p. 160). The sheet applies numerical gains and lists reminders. Players handle reaction costs, situational actions, flavor effects and ancestry trait spending at the table.
- [Advancement tests](../apps/web/src/lib/dc20-advancement.test.ts) check every class table, repeats, spell grants, imports, editing and resource expenditure. [Campaign tests](../apps/web/src/lib/dc20-campaign.test.ts) check Heal learned on a new path. [Browser tests](../apps/web/e2e/dc20-advancement.spec.mts) check a Champion switching paths, Adept Multiclass, reload and a Cleric changing domain choices.

### Next steps

#### Complete step 1 — system-independent host

Use [Blades in the Dark SRD](blades-in-the-dark-plan.md) as the next system. The first playable milestone follows an assisted Prowl roll through shared clock progress and resistance. The [audit](audits/system-specific-code-2026-12-19.md) lists the remaining host assumptions. Fix them in the order needed for this milestone.

1. **Installation and validation.** Generate one declarative package inventory for browser, server, CLI and Docker. Support source records without levels, isolate SRD-specific schemas and load only installed demos. Verify rule composition changes the pin and identical rebuilds preserve it.
2. **Creation and sheets.** Generate playbook choices, action ratings, stress, harm and XP from data. Support advancement without character levels. Remove spell and damage assumptions in shared controls. Test desktop and narrow layouts.
3. **Campaign capabilities.** A package can omit initiative. Opening a Blades sheet must show neither tracker nor combat banner and must make no encounter requests. Keep both existing initiative algorithms. Test renamed view IDs, critical labels, timing options and difficulty settings on the games that use them.
4. **Rolls.** Run the [fixed d6 examples](blades-in-the-dark-plan.md#character-and-roll-acceptance-checks) locally and on the server. Preserve every face, the signed pool size and the outcome. Keep animation separate from resolution. Retain coverage of D&D and DC20 advantage and critical policies.
5. **Shared records and actions.** Render crew data and clocks through reusable components. Bind resolution, cost and replacement policies per action. Require the helper’s approval before charging stress. Test stale revisions, retries, disconnection and cross-campaign rejection. Keep separate tests for mixed targeting mechanisms and variable costs.
6. **Verification.** Add Blades identifiers to the [source scan](../apps/web/src/lib/system-neutral-code.test.ts) when the package lands. Confirm that a clean build can add or remove the package without editing host code, package-specific JavaScript or Docker instructions. Run the [release checks](blades-in-the-dark-plan.md#release-checks) including regressions for both installed games.

Blades is planned. The [source review](blades-in-the-dark-plan.md#source-and-scope) distinguishes playbook templates from complete named playbooks. The [formula example](blades-in-the-dark-plan.md#verified-formula-example) ran on the current engine. Campaign and sheet integration remain open.

#### Continue step 4 — DC20 content

Each slice cites the beta PDF’s pages and includes package rules, unit tests and a browser test. Reuse shared blocks, effects and forms wherever the rules match.

- **4.4 Advancement.** Implement level 5 from p. 154 and the class tables. Raise Combat Mastery to 3, the attribute cap to 4 and the mastery limit to Adept. Check class resource gains and preserve earlier choices, including Paragon, through editing. Add the later Paragon talents with levels 6 and 9 (p. 161).
- **4.5 Classes and ancestries.** Implement class and subclass features for all 13 classes and ancestry traits with their point budgets.
- **4.6 Spells and maneuvers.** Complete both catalogs with actions the sheet can roll.

The level 10 Monk browser test previously timed out under load. Monitor it in the full browser run.

### Defining a system with package data

Each package currently assembles its manifest in `index.mjs`. The [registry](../apps/web/src/lib/installed-packages.mjs) imports those manifests for the browser and campaign server. Each manifest includes the following data.

- `releases.json`: the system, edition, engine version and the files each release's digest covers.
- `presentation.json`: the system's labels and browser path.
- `rules/`: evaluation steps and named rules in [formulas](../packages/system-workflows/formula.mjs), read through `rules-core`.
- `sheet/`: the sheet program, with its frame (summary, subtitle, quick actions, initiative), views, blocks and commands.
- `creation/`: guided forms that read the rules, such as create, edit and level-up.
- `campaign.json`: what the campaign server does for the system, by rule name (see step 1 and slice 5 above).
- The required `document` entry supplies `schemaVersion` and optional JSON Schemas for `build` and `state` to the [shared reader](../packages/system-workflows/character-document.mjs).

When a rule does not fit, extend the formula language or the generic host effects for every system. Do not add a module for one system.

Today a new system needs a package directory with `releases.json`, a generated content manifest, registry membership and inclusion in the [Docker image](../Dockerfile#L33). The campaign server discovers releases on disk and requires a matching registry entry. The CLI searches generated manifests. The [installation work](#next-steps) will consolidate these paths.

### Forms whose choices depend on each other

A D&D choice can refill several others. Picking a species, for example, changes the skills, feats and spells on offer. The [guided form runtime](../packages/system-workflows/guided-form.mjs) covers this case with three parts in the package's [`creation` directory](../packages/content-srd-5.2.1/creation/index.mjs):

- `definitions` are named values, such as `expertiseCount`, or functions, such as `featInfo(id)`. They read the rules entities and the draft.
- `actions` change the draft. Each field names the action it runs, and an action lists its steps in order.
- `forms` give each form its starting draft, checks, layout and saved document.

Text that starts with `=` is a [formula](../packages/system-workflows/formula.mjs). Formulas can only read the values and functions passed to them. A missing value equals `null`, and reading a property of a missing value also gives `null`. [Templates](../packages/system-workflows/program.mjs) build lists and objects with `$each`, `$when`, `$let`, `$spread` and `$value`.

Digests leave these files out because they only prepare a character. The pinned rules engine still checks every saved character.

### Sheets whose panels depend on the rules engine

The D&D sheet has many panels that react to each other, such as an attack whose damage depends on the chosen grip. The [sheet runtime](../packages/system-workflows/sheet-program.mjs) reads them from the package's [`sheet` directory](../packages/content-srd-5.2.1/sheet/index.mjs). Each file holds up to three parts:

- `definitions` are named values and functions, as in forms.
- `blocks` describe what a panel shows. A field without an `action` stores its value under its own ID.
- `commands` are the steps a button runs. A step can roll dice, save the character, set fields, show a message or open a form. `$require` stops the command when its condition is false, and `$fail` stops it with a message.

A button with an `icon` (such as `plus`, `minus` or `delete`) shows only the icon; its label becomes the accessible name and tooltip. The `rolls` of the summary appear as roll buttons under the character's name, apart from the value cards that open explanations. The D&D sheet puts its initiative roll there.

Sheet and form formulas reach the package's rules through five [generic verbs](../apps/web/src/lib/rules-functions.ts), each naming a rule of the package:

- `rules.evaluate(character)` works out the sheet.
- `rules.read(name, args, input)` reads a definition, such as `rules.read('lifeStatus', [character.state])`.
- `rules.propose(id, character, request)` works out a transition, such as `rules.propose('rest', character, request)`.
- `rules.resolve(id, evaluation, request)` answers a request, such as an attack roll's options.
- `rules.commit(character, parts)` returns the character with new parts, such as `{state}`, and counts the revision.

The D&D sheet's `base.json` builds helpers from them, such as `stateChange(character, rule, args)` and `loadoutChange(character, rule, args)`. The [host](../apps/web/src/lib/declared-sheet.ts) finds a package's sheet, forms and rules in the [installed packages](../apps/web/src/lib/installed-packages.mjs) by the ruleset of its content, carries out each step and contains no D&D rules. [`openRules`](../packages/rules-core/src/engine.ts) opens the rules of any package; the former D&D-named helpers survive only for tests, in `packages/rules-core/src/test/dnd`. Digests leave the sheet out because the pinned rules engine checks every saved character.

### Rules that change a character

The [transition runtime](../packages/system-workflows/transition-program.mjs) works out a change such as a rest from the package's [`rules` directory](../packages/content-srd-5.2.1/rules/index.mjs). A transition has four parts:

- `request` is the shape of what the player asks for.
- `checks` list the issues that stop it.
- `changes` run in order. Each names a place in the character, its new value, and the reason and sources that the sheet explains. Later changes see earlier ones as `next`.
- `result` adds what the caller needs beyond the changes.

A resolution answers a request without changing the character, such as how to roll an attack with its declared benefits. It has a `request`, `checks` whose first message refuses the request, and a `result`.

Simpler changes, such as damage, are definitions that take the state and return the new one. `packages/rules-core` reads them by name.

The sheet of a character is built by `steps`. Each step is a list of entries that add to it, and reads the sheet so far as `partial`. An entry can set a value with its explanation (`derive`), explain something else (`explain`), set `facts`, `append` to lists, `set` whole parts or report an `issue`. The [entry schema](../packages/system-workflows/evaluation-steps.mjs) describes each field. The [`evaluation`](../packages/content-srd-5.2.1/rules/evaluation.json) lists what an empty sheet holds, the order of the steps and the finished result. The engine refuses a package whose list leaves out a step.

A spell in `sharedSpells` can be cast on other characters of a campaign. The package also gives it a dialog in [`targeted-actions.json`](../packages/content-srd-5.2.1/targeted-actions.json).

Formulas call the host as `rules.name(…)`. `rules.calculate` and `rules.check` work out the expressions and conditions in a package's rule records, such as the number of Rages for a level. The release digest covers the `rules` directory, and recorded [evaluations and rests](../apps/web/src/lib/system-releases.test.ts) show when a change alters their results.

### After the D&D conversion

The D&D package supplies creation and level-up forms, sheet views, character evaluation and play transitions. The shared interpreter exposes operations such as `rules.calculate`, `rules.evaluate` and `rules.propose`. Check resolution, campaign targeting and encounter behavior still have [host dependencies](#next-steps).

These steps followed the conversion:

- The D&D release digest covers the `rules` directory and the multiclassing data.
- A campaign always has a complete pin. The server no longer guesses the system, edition or rules of a campaign or character that does not name them, and the older roll and encounter endpoints are gone. Every change goes through the campaign command endpoint.
- A D&D save must record its tool choices and the feat chosen at each level. The dialog that filled in missing tool choices is gone.
- DC20 release 16 adds an inventory to every character. The [baseline](../packages/test-fixtures/system-workflows/dc20-baseline.snap) tracks the shared behavior with current equipment, AP limits and static actions. Release 17 replaces the three static rest actions with a parameterized command and a rolled action.

### Releasing a rules package

Each system package has a `releases.json` ([D&D](../packages/content-srd-5.2.1/releases.json), [DC20](../packages/content-dc20-0.10/releases.json)). It names the system, edition and engine version, and lists the installed release’s data files and content digest. The [release reader](../apps/web/scripts/system-releases.mjs) handles every system the same way and contains no system names.

Campaigns store the digest of the installed release. The [release tests](../apps/web/src/lib/system-releases.test.ts) check which files the digest covers and detect changes. A changed digest invalidates the previous pin.

The digest excludes source code, package assembly, creation forms and sheet programs. Rebuilding identical data leaves the pin intact. Changes in how code assembles or interprets those files require a separate behavior check and an engine version change if they affect pinned results. Recorded snapshots cover behavior: [evaluated characters](../apps/web/src/lib/system-releases.test.ts) for D&D, and [characters, sheets, rolls, healing, attacks, turn order and the command list](../apps/web/src/lib/dc20-releases.test.ts) for DC20.

- When released data changes, give the release a new version and digest. Use the rules upgrade command only for campaigns whose characters still validate.
- When D&D code changes a snapshot, update the snapshot if pinned campaigns keep their results, such as for an added field. Otherwise change `engineVersion`, which also requires the upgrade command.
