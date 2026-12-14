# Resource exchanges

Some features trade spell slots and uses of a resource for each other. They are ordinary actions: the
authoring data states the cost and the gain, and the `action` transition in
`packages/content-srd-5.2.1/rules/actions.json` applies both or neither.

| Feature             | Class, level | Cost                                     | Gain                              |
| ------------------- | ------------ | ---------------------------------------- | --------------------------------- |
| Font of Magic       | Sorcerer 2   | A spell slot                             | Sorcery Points equal to its level |
| Font of Magic       | Sorcerer 2   | 2, 3, 5, 6 or 7 Sorcery Points           | A slot of level 1–5               |
| Font of Inspiration | Bard 5       | A spell slot                             | One Bardic Inspiration            |
| Wild Resurgence     | Druid 5      | A spell slot, when no Wild Shape is left | One Wild Shape                    |
| Wild Resurgence     | Druid 5      | One Wild Shape, once for each Long Rest  | A level 1 slot                    |
| Uncanny Metabolism  | Monk 2       | Its own use, once for each Long Rest     | All Focus Points and Hit Points   |

## Data

- `spendsSpellSlot: true` takes the slot that the request names in `slotId`, a spell level or `pact`.
- `restoresResource` gives a fixed `amount`, an `amountFact`, or `perSlotLevel` uses for each level of
  the slot. The gain stops at the maximum of the resource.
- `createsSpellSlot.options` lists the slot levels with their cost and minimum class level. The
  extractor reads the costs of Font of Magic from the Creating Spell Slots table.
- `alsoSpends` names a second resource, such as the Long Rest limit of Wild Resurgence.

The extraction helper is `extraction/srd_extract/spell_slot_exchange.py`.

## Created slots

A created slot lowers `expendedSpellSlots` for its level. The number is negative while the character
has more slots than the class table gives, and the sheet then shows for example 3 / 2. A Long Rest
sets it back to zero, which removes the created slot.

## Wild Companion

Wild Companion is not an exchange but a way to cast Find Familiar. The feature has a
`grantedCastings` entry, so the spell is on the Druid's sheet. The player pays with a use of Wild
Shape or with a slot. The cast needs no Material components and cannot be a Ritual. The familiar is
Fey, and `endsOnLongRest` removes it when a Long Rest finishes.

## Table decisions

The player decides when a turn starts or Initiative is rolled. The sheet does not limit Wild
Resurgence to once for each turn or ask whether Initiative was rolled for Uncanny Metabolism.
