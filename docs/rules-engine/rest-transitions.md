# Rest state transitions

The rules kernel exports `proposeRest(evaluationInput, request)`. It evaluates the character and
returns an immutable, source-linked preview rather than changing the character document.

## Short Rest

A Short Rest proposal:

- requires at least 1 current Hit Point;
- optionally accepts explicit Hit Die rolls grouped by class;
- validates remaining Hit Dice and each roll's die range;
- adds the Constitution modifier to each roll, with a minimum of 1 HP per die;
- caps healing at maximum HP;
- increments expended Hit Dice;
- applies only resource rules whose event is `short-rest`;
- restores all expended spell slots when the active spellcasting model declares Short-Rest slot
  recharge, as Pact Magic does.

For the level-1 Barbarian fixture, spending one d12 Hit Die and rolling 5 restores up to 8 HP. A
Short Rest restores one expended Rage use, not every use.

For the level-5 Fighter fixture, a Short Rest restores one Second Wind use and all expended Action
Surge uses. The different amounts come from each feature's own recharge data.

## Optional spell-slot recovery

Short Rest requests may include `spellSlotRecoveries`, each with a granted feature's `sourceId`
and explicitly selected slot levels/counts. Natural Recovery and Arcane Recovery use the same
validation and atomic transition path. Selection cannot exceed the feature's combined-level budget,
the maximum eligible slot level, or actual expenditure. A feature can be used only once before
Long Rest, and partial recovery still spends the use. Ordinary Short Rests leave these optional
uses untouched. Invalid choices reject the entire rest proposal, including Hit Dice and resource
recharges. Recovered slots and spent feature uses cite the relevant feature's source spans.

The Play UI's combined Short Rest/recovery button is the rest itself, not an extra benefit to
apply after taking a separate Short Rest. Natural Recovery's free spell casting is a different
resource and neither consumes nor recharges its spell-slot recovery use.

## Long Rest

The modeled Long Rest proposal:

- requires at least 1 current Hit Point;
- restores all lost HP and spent Hit Dice;
- resets Death Saving Throw marks when HP is regained;
- expires Temporary Hit Points;
- reduces Exhaustion by 1;
- ends Concentration during the required sleep;
- restores all expended spell slots;
- applies resource rules whose event is `long-rest`.

Long Rest benefits cite the glossary rule on SRD page 185; Short Rest and Hit Die spending cite page 187. Resource changes retain the source of the feature that defined their recharge rule.

A Human's Resourceful trait also proposes setting Heroic Inspiration to true after a Long Rest.
That change cites the Human species entry on page 86 and remains immutable and previewable with
the rest of the proposal.

## Current boundary

Ability-score reductions are not yet represented by the character model. Rest duration,
interruption, the 16-hour interval between Long Rests, food, watch order, and timed effect
expiration require clock/campaign context and remain outside this proposal.

## Changing selections on a rest

A class can let the player change some of its selections after a rest. Its data states the event and
how many selections one rest can replace:

| Selection       | Classes                    | Replacements for each rest | SRD pages  |
| --------------- | -------------------------- | -------------------------- | ---------- |
| Prepared spells | Cleric, Druid, Wizard      | Long Rest: any             | 37, 42, 78 |
| Prepared spells | Paladin, Ranger            | Long Rest: 1               | 54, 58     |
| Prepared spells | Wizard 5+ (Memorize Spell) | Short Rest: 1              | 79         |
| Cantrips        | Wizard                     | Long Rest: 1               | 77         |
| Weapon Mastery  | Barbarian, Fighter         | Long Rest: 1               | 29, 48     |
| Weapon Mastery  | Paladin, Ranger, Rogue     | Long Rest: any             | 54, 59, 62 |

The `restSelections` rule lists them with their eligible replacements, and a rest request names each
change in `selectionReplacements`. A multiclass character has one Weapon Mastery list, so the limits
of its classes add up. A rejected change leaves the whole rest unapplied.

Choose the replacements under **Play → Rest & recovery** before taking the rest.

Bards, Clerics, Druids, Sorcerers and Warlocks replace one cantrip when they gain a level in that
class instead. Wizard cantrips are locked during level up.

Prepared spells follow `spellPreparationChange` of the class, or of a feature such as Memorize Spell
that names the class. Bards, Sorcerers and Warlocks replace one at level up instead. The other
classes fill new places at level up and keep the spells that they already prepared. A list that is
incomplete or no longer valid can be repaired at any time with **Spells → Correct preparation**.
