# Ongoing effects

Casting a spell whose duration isn't Instantaneous records it in `state.ongoingEffects` (release
0.16.0). While it lasts, an **Ongoing effects** card on the Play, Combat and Spells tabs reminds the
player of it. `packages/content-srd-5.2.1/sheet/status.json` describes the card; no code knows the
spells.

## The card

- It shows the spell's duration and, for a higher slot, the slot level.
- **End** dismisses it. Ending the spell you concentrate on also ends Concentration and the
  statuses it sustains.
- A Concentration spell's card disappears when Concentration ends, and casting another
  Concentration spell replaces it. Casting the same spell again starts it over.
- A Long Rest ends spells of 8 hours or less; `shortDurations` in `rules/rest.json` lists them.
- When the spell has a status on the sheet, such as Fly, the card offers **On me** to turn it on
  for the caster.
- A spell without tracked data shows the first sentence of its description.

## Tracked data

`extraction/srd_extract/spell_effects.py` adds `ongoingEffect` to a spell, checked against its
description:

| Field                        | Meaning                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------- |
| `counters`                   | What the spell counts, each with an `id`, a `label` and its `initial` value   |
| `rolls`                      | Buttons that roll dice: `diceSize`, and `diceCount` or `diceCountFromCounter` |
| `successAtLeast`             | A roll succeeds when any die reaches this number                              |
| `onSuccess.decrement`        | The counter that a success lowers by one                                      |
| `successText`, `failureText` | What the sheet reports after the roll                                         |
| `endsWhenCounterIsZero`      | The counter whose last point ends the spell                                   |
| `notes`                      | Reminders shown on the card                                                   |

**Mirror Image** counts three duplicates. When a creature hits you, the card rolls a d6 for each
remaining duplicate; if any shows 3 or higher, a duplicate is destroyed instead of you being hit.
The spell ends with the last duplicate.

## Plan for other spells

Each step adds data and, where needed, a shared field; none names a spell in code.

1. **Self-only buffs start their status.** When a spell's range is Self and it has a status, such as
   Shield or Blur, casting turns the status on, and ending the card turns it off. Spells cast on
   others keep the **On me** button.
2. **Repeated actions.** Spells that attack or deal damage again on later turns, such as Spiritual
   Weapon, Flaming Sphere, Moonbeam and Call Lightning, get their later roll on the card, using
   the damage that `spell_damage.py` already marks `later`.
3. **More counters.** Spells that count something down, such as the remaining uses or targets
   their text names, get `counters` and `rolls` with the same fields as Mirror Image.
4. **Saves at the end of a turn.** Spells whose targets repeat a save, such as Hold Person, show
   the DC and the save on the card.
5. **Turn-based expiry.** In a campaign with initiative, effects of a round or a minute end when
   their rounds have passed.
6. **Effects on others.** In a campaign, a spell cast on another character shows its card on that
   character's sheet too.
