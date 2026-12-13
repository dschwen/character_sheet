# Data-driven character creation and campaign play

Character storage is shared by account. Character creation begins by choosing a system. The same switcher and library show characters for both systems and open the appropriate sheet. JSON imports carry their system in the document, so they open in the right editor.

## Current implementation

- D&D 5e (2024) retains its existing ruleset reference, build schema, rules evaluator, and campaign bundle digest. Existing saves need no migration.
- DC20 Beta 0.10 has a separate document schema with an explicit system, edition, build, and play state. A save cannot change a character’s system. The DC20 sheet and its server validation share the same rule calculations. Its personal sheet uses an independent rules ID.
- Browser drafts, server revisions, authentication, the character library, and dice rendering are shared. D&D already sources many choices and progression tables from content, while its production builder still assembles a D&D draft.
- DC20 level-one creation and editing use shared form controls with catalog choices, grouped fields, budgets, and standard array validation from the [creation package](../packages/content-dc20-0.10/creation.json). The browser and personal-character save API both use the [creation evaluator](../packages/system-workflows/creation.mjs). Existing DC20 documents retain their format.
- The [DC20 sheet definition](../packages/content-dc20-0.10/sheet.json) declares panels, derived formulas, health thresholds, resource limits, actions, and dice policies. The [sheet evaluator](../packages/system-workflows/sheet.mjs) supplies the bounds for rendering, initialization, edits, and server validation. Local actions propose resource changes together or describe a roll. The browser continues to use the common dice renderer and offline storage. A D&D fixture uses this same path for slot spending and long-rest recovery.
- Campaign creation offers D&D 5e (2024) and DC20 Beta 0.10. Each campaign stores the system, edition, package version and rules digest. Older campaigns acquire a D&D system and edition alongside their existing pin. The library filters assignments by compatibility, and the same boundary applies to server imports and edits.
- DC20 campaigns support shared rosters, downloads, revision-checked editing and shared dice. The [encounter definition](../packages/content-dc20-0.10/encounter.json) supplies the Encounter DC field, party threshold, turn policy, initiative check and end-of-turn resource action. Package 3 adds [one-use initiative benefits](../packages/content-dc20-0.10/initiative-benefits.json). The command runner spends outgoing benefits when their roll is saved and tracks when the GM resolves the first incoming attack.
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

| Area               | Implemented                                                                                                                                                                                     | PDF pages                                  |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Level-one creation | Point buy, standard array, one or two ancestry names, all 13 base class choices, background skill, trade and language selections and point conversions                                          | 11, 15, 19–23, 151–154, 163–164, 177–223   |
| Derived sheet      | Prime modifier, combat mastery, class HP and resources, PD, AD, save DC, initiative, speed, jump, Death’s Door threshold and editable damage reduction                                          | 12, 23–28, 34–38, 41–42, 115, class tables |
| Play               | Flat attribute and skill checks, attribute saves, attack, martial, spell and initiative checks, stacked advantage or disadvantage, critical dice, HP and resource tracking, manual rest actions | 24–32, 35, 41–42, 115–116, 146             |
| Storage            | Browser sheets, account synchronization, revision-aware autosave, edit and delete, JSON export and import                                                                                       | Application behavior                       |

The DC20 [sheet presentation](../packages/content-dc20-0.10/presentation.json) groups existing rules into Overview, Combat, and Spellcasting. The shared renderer displays attribute cards and mastery rows and routes all checks through the existing roll evaluator. Combat surfaces die rolls and resources alongside the campaign encounter tracker. Spellcasting provides the spell check, Save DC, class-table spell count and AP and Mana inputs. Package 7 also displays the Cleric’s learned spells and resolves two targeted healing spells.

The character creation examples and class tables disagree on some base values. Use the class tables for class HP, mana and stamina. Use the general formulas for checks and defenses. Class and ancestry features, equipment, spells and maneuvers can be recorded in notes. Numeric ancestry, class, or equipment adjustments can be entered separately where the sheet exposes a corresponding bonus.

## Migration and release gates

| Order | Deliverable                                                                                                                                                                                                                                                                                                                  | Acceptance check                                                                                                                                                                                                                                                                                                      |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Introduce the package manifest, catalog, creation workflow and fact validation. Use a single creation renderer for DC20 and D&D. Project the existing D&D catalog and draft rules into the form model so all supported choices remain available.                                                                             | Both systems open the same dialog with package-defined steps and shared fields. The DC20 workflow and D&D fixture exercise JSON validation. The live D&D adapter uses the SRD catalog, builder validation, and derived character preview. Existing DC20 saves round-trip with the same choices, HP and resources.     |
| 2     | Generate character sheets and actions. Convert DC20 checks and resource actions plus a D&D spell-slot and effect workflow first. Migrate remaining existing controls as equivalent package definitions become available.                                                                                                     | Both sheets display their expected stats and offer valid actions from their package. Editing a formula or recovery rule changes the preview and committed result consistently. Keyboard input and validation work on desktop and narrow viewports.                                                                    |
| 3     | Add the campaign system picker and package registry. Explicitly map old documents from their recorded system or legacy D&D ruleset. Preserve old rule pins, revisions, and IDs. Use boundary adapters to read legacy documents and commands during the transition.                                                           | Old browser imports and campaigns reopen after an upgrade. Backfilling pins is safe to retry. Cross-system assignment, unavailable packages, and failed upgrade previews leave campaign data intact.                                                                                                                  |
| 4     | Move initiative and cross-sheet effects to the generic command runner. Encode existing D&D initiative, Bless and timer behavior, then DC20 encounter setup and initiative from the beta’s combat rules, pp. 115–118. Convert the optional out-of-combat round control to a package-described action.                         | Two players and a GM see the same encounter after reconnecting. A D&D roll enters the sorted tracker once and accepts GM override. A DC20 party check selects the starting side, slots alternate and the package refreshes AP at the declared point. A repeat cast spends once and expiry removes the correct source. |
| 5     | Complete the supported DC20 level-one catalogs and extend progression within the shared contract. Encode ancestry trait budgets, class options and paths, equipment, spells and maneuvers, rolled attributes, talents, and source-specific grants. Audit the beta’s class tables and changelog against each published slice. | The package has source-linked rules and fixtures for supported options. Tests cover invalid selections, resource and action transitions, and explicit manual adjudication for rules outside automated coverage.                                                                                                       |

D&D and DC20 use the same [creation renderer](../apps/web/src/components/creation-form.tsx) for step navigation, choices, input controls, review, and validation feedback. The [D&D forms](../packages/content-srd-5.2.1/creation/index.mjs) and the [DC20 creation definition](../packages/content-dc20-0.10/creation.json) are both package data. D&D level-up and the dialog for recording missing tool choices come from the same data. Changing these forms leaves the character document formats and campaign rules pins intact.

The system picker opens a single [creation dialog](../apps/web/src/components/creation-dialog.tsx). A [sheet binding](../apps/web/src/lib/sheet-packages.ts) supplies definitions, views, and state changes to the generic character-sheet route. The earlier DC20 browser URL remains a bookmark alias. Both systems use package-described navigation, the same attribute and skill controls, and the same character switcher. The pinned rules package supplies action metadata, eligible targets, and available resource choices to the shared action form. D&D [Bless](../packages/content-srd-5.2.1/targeted-actions.json) and DC20 [Heal](../packages/content-dc20-0.10/targeted-actions.json) use the same form and command runner.

D&D and DC20 now open the shared sheet renderer from browser and campaign routes. Sheet layout records place common blocks for checks, commands, fields, facts, and results. The [D&D sheet](../packages/content-srd-5.2.1/sheet/index.mjs) is package data that calls the rules engine for evaluation and state transitions. The legacy D&D React screens and the sheet modules that replaced them have been removed from the workspace. The campaign tracker and combat announcement use shared renderers. Initiative policies supply visible controls, field options, turn lists, and command parameters from the encounter definition and state. Validate play, advancement, and persistence against the shared entry points before deploying the cutover.

The DC20 creation, sheet, membership and team encounter slices run in the application. The [D&D creation fixture](../packages/test-fixtures/system-workflows/dnd5e-level-one.json) and [D&D sheet fixture](../packages/test-fixtures/system-workflows/dnd5e-sheet.json) exercise their shared renderers and evaluators. A campaign can edit sheets with the matching installed bundle and download them if that bundle is unavailable. DC20 package 1 supports roster editing, package 2 adds encounters with initiative reminders, package 3 supports spending initiative benefits, and package 4 adds [delayed initiative](../packages/content-dc20-0.10/delayed-initiative.json).

DC20 package 5 adds the base Heal cast from beta page 100. The [command runner](../apps/web/scripts/campaign-commands.mjs) spends 1 AP and 1 MP, rolls the Spell Check, caps restored HP at the recipient’s maximum, and records the roll in one transaction. The committing server notifies both sheets through the campaign event stream. Players confirm their learned spell, ability to act, and a living target within five spaces because the sheet does not track spell selections or positions. Enhancements, situational modifiers, and critical-failure conditions remain table adjudications. Earlier pins remain available and the host can upgrade a campaign through the existing rules upgrade workflow.

DC20 package 6 adds [Mass Heal](../packages/content-dc20-0.10/mass-heal.json) from beta page 102. Its declaration spends 2 AP and 1 MP and applies one Spell Check’s result to every selected recipient in a declared two-space-diameter sphere. Every participating revision is checked before the server spends points or restores HP. Package 5 continues to resolve its original digest and supply its Heal declaration.

DC20 package 7 adds a [Cleric spell loadout](../packages/content-dc20-0.10/spell-loadouts.json) using the Divine spell list and the starting allotment on beta pages 67 and 187. The builder validates four distinct spells and the generated sheet lists each selection. Heal and Mass Heal open the shared targeting dialog from their spell rows. Both the action options and the committing server command check the saved loadout. The remaining Divine spells can be learned and resolved at the table.

Existing character documents remain valid. Players can add spell choices in Edit character after their campaign uses package 7 or later. Existing campaign pins still load packages 1–6. Classes without a spell loadout can resolve spells at the table.

DC20 package 8 adds a [Cleric starting kit](../packages/content-dc20-0.10/starting-equipment.json) from beta pages 135–140 and 187. The shared builder offers three arsenal slots, light armor, trade tools, and a choice of held items. The sheet applies armor, shield, Guard, and focus bonuses from the saved kit. Existing Clerics can opt in to the kit from the Equipment panel. Package 7 and earlier campaigns retain their saved rules pins.

From Equipment, a player can attack with a held weapon against a table-supplied PD. The rules spend 1 AP and compute hit, damage, Impact, and critical outcomes. In a campaign, the server validates the turn and held weapon, then commits the roll and AP together. The table supplies situational modifiers, adjudicates range and effects such as Exposed, and applies damage to the target.

DC20 package 9 adds the [Cleric Order](../packages/content-dc20-0.10/cleric-order.json) from beta page 188. A Cleric chooses an Elemental or Mystical damage type and two domains. Magic can repeat and increases maximum Mana, grants a spell, and expands regular spell choices by its selected [tag](../packages/content-dc20-0.10/spell-tags.json). Knowledge adds two Skill Points and removes the point normally spent raising a Knowledge Trade’s mastery limit to Adept. War and Peace grant training and an Attack or Defense Maneuver respectively. Peace unlocks heavy armor and shields, including their defense and Speed adjustments.

The sheet presents the selected domains and their other benefits for use at the table, including reactions, aura effects, damage reduction and resistance, Darkvision, maneuvers, and heavy equipment’s disadvantage on Agility Checks. Existing Clerics can add an Order from the Overview panel. Existing saves load without an Order, and package 8 and earlier campaign pins retain their rules. Level-2 advancement and timed effects remain open.

DC20 package 10 [corrects released rules](../packages/content-dc20-0.10/corrections.json). Packages 1–9 keep their earlier behavior.

- Stamina refills when combat ends, after a Short Rest, and on a Long Rest (beta page 42).
- Heal and Mass Heal reject a target at or below its Death Threshold (page 35).
- A weapon attack, Heal, or Mass Heal outside the character’s turn must be declared as a Reaction or Held Action. A Held Action spends no more AP because the player paid when declaring it (page 46).
- A weapon attack can spend the selected initiative benefits. The Heal and Mass Heal dialog does not apply them.
- Editing a build keeps the points already spent when a maximum changes, so a new class starts with its resources available.
- A skill can reach Adept for three Skill Points in total and a +4 bonus (page 21).

### Defining a system with package data

DC20 has no code of its own. A system is a set of JSON files that the shared engine interprets, and a [test](../apps/web/src/lib/defined-systems.test.ts) runs an invented system the same way. D&D is being converted: its forms and character sheet are data, while its rules engine is still code. See [what remains](#remaining-dd-conversion).

Each release file changes the definition built by the releases before it. [Release changes](../packages/system-workflows/releases.mjs) merge objects, remove a value with `null`, and edit a list by entry ID, field path or position. The [system loader](../packages/system-workflows/system.mjs) checks the result and reads these parts:

- `creation`: catalogs, fields, limits and point budgets. A catalog can combine others, filter by tag, or list earlier selections. A group holds choices that only some characters make, such as a spell loadout, and older saves can omit it.
- `sheet`, `tables`, `items` and `lists`: formulas, resources and actions, class tables, chosen items and their bonuses, and IDs gathered from several choices.
- `attack`, `targetedActions`, `timing`, `encounter`, `initiativeBenefits` and `delayedInitiative`: campaign play.

Formulas and conditions share one [expression vocabulary](../packages/system-workflows/expression.mjs). When a rule does not fit, extend that vocabulary for every system. Do not add a module for one system.

`presentation.json` holds views, creation steps, card layout and wording. It cannot change results, so digests leave it out.

To install a new system, add its package directory with a `releases.json`. The campaign server finds it there. The static site needs an `index.mjs` listing the files and a line in the [installed packages](../apps/web/src/lib/system-packages.mjs).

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

Formulas call the rules engine as `rules.name(…)`, using the [functions the host provides](../apps/web/src/lib/rules-functions.ts). The [host](../apps/web/src/lib/declared-sheet.ts) carries out each step and contains no D&D rules. Digests leave the sheet out because the pinned rules engine checks every saved character.

### Rules that change a character

The [transition runtime](../packages/system-workflows/transition-program.mjs) works out a change such as a rest from the package's [`rules` directory](../packages/content-srd-5.2.1/rules/index.mjs). A transition has four parts:

- `request` is the shape of what the player asks for.
- `checks` list the issues that stop it.
- `changes` run in order. Each names a place in the character, its new value, and the reason and sources that the sheet explains. Later changes see earlier ones as `next`.
- `result` adds what the caller needs beyond the changes.

A resolution answers a request without changing the character, such as how to roll an attack with its declared benefits. It has a `request`, `checks` whose first message refuses the request, and a `result`.

Simpler changes, such as damage, are definitions that take the state and return the new one. `packages/rules-core` reads them by name.

The sheet of a character is built by `steps`. Each step is a list of entries that add to it, and reads the sheet so far as `partial`. An entry can set a value with its explanation (`derive`), explain something else (`explain`), set `facts`, `append` to lists, `set` whole parts or report an `issue`. The [entry schema](../packages/system-workflows/evaluation-steps.mjs) describes each field. `character-evaluator.ts` still runs the steps between the parts that are code.

Formulas call the host as `rules.name(…)`. `rules.calculate` and `rules.check` work out the expressions and conditions in a package's rule records, such as the number of Rages for a level. Digests leave the `rules` directory out until the whole engine is data. Recorded [rests](../apps/web/src/lib/system-releases.test.ts) show when a change alters their results.

### Remaining D&D conversion

| Part                                                                                                                                                                  | State                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Creation, level-up and tool choice forms                                                                                                                              | Package data                                                                                                                                    |
| Character sheet, rolls and spell preparation                                                                                                                          | Package data                                                                                                                                    |
| Actions, spells, items, rests, damage and status effects                                                                                                              | Package data                                                                                                                                    |
| Spell preparation, attack options, reactions, grappling, feature, Expertise and tool choices                                                                          | Package data                                                                                                                                    |
| Evaluating origins, progression, abilities, status effects, conditions, movement, auras, feature benefits, equipment, attacks, D20 tests, Hit Points and spellcasting | Package data                                                                                                                                    |
| Evaluating species traits                                                                                                                                             | Code in [`character-evaluator.ts`](../packages/rules-core/src/character-evaluator.ts)                                                           |
| Casting Bless in a campaign, and its timer                                                                                                                            | Code in [`campaign-bless.ts`](../packages/rules-core/src/campaign-bless.ts) and the [campaign server](../apps/web/scripts/campaign-casting.mjs) |

Convert the rules engine in slices. Compare each slice with the code it replaces on randomly played characters before deleting that code. All saved characters and campaigns are test data for now, so a slice may break old saves and pins when that keeps the result simpler. When the engine is data:

- Add the `rules` directory to the D&D release, so its digest covers the rules.
- Remove the support for campaigns and saves from before package versions, and the bundle digests that only they use.
- Reduce DC20 to its newest release.

### Releasing a rules package

Each system package has a `releases.json` ([D&D](../packages/content-srd-5.2.1/releases.json), [DC20](../packages/content-dc20-0.10/releases.json)). It names the system, edition and engine version, and lists each release’s data files and content digest. The [release reader](../apps/web/scripts/system-releases.mjs) handles every system the same way and contains no system names.

A content digest covers the release’s own data and every earlier release. Releases made before this format also keep the bundle digest that campaign databases already store. If released data changes, that release and all later ones receive new digests, so campaigns pinned to them stop resolving and the [release test](../apps/web/src/lib/system-releases.test.ts) fails.

Source code is outside the digest, so refactoring and rebuilding leave pins intact. Recorded snapshots cover behavior: [evaluated characters](../apps/web/src/lib/system-releases.test.ts) for D&D, and [characters, sheets, rolls, healing, attacks and turn order](../apps/web/src/lib/dc20-releases.test.ts) for each DC20 package. They do not cover the server commands.

- To change a DC20 rule, add a data file and a release. Do not update an existing digest or snapshot.
- D&D installs one release at a time. When its data changes, replace the release with a new version and digest. Campaigns on the earlier release need the rules upgrade command.
- When D&D code changes a snapshot, update the snapshot if pinned campaigns keep their results, such as for an added field. Otherwise change `engineVersion`, which also requires the upgrade command.
