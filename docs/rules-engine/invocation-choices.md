# Eldritch Invocations with their own choices

Source: SRD pages 72–74.

## One option per target

Four invocations can be gained more than once, each time with a different target. The package has
one option for each invocation and target, such as "Agonizing Blast: Eldritch Blast", in the same
way as it has one Magic Initiate feat for each spell list. Choosing each option only once then
gives the rule that targets must differ.

| Invocation                | Targets                               | Effect on the sheet                        |
| ------------------------- | ------------------------------------- | ------------------------------------------ |
| Agonizing Blast           | Warlock cantrips that deal damage     | Adds the Charisma modifier to damage rolls |
| Eldritch Spear            | Those with a range of 10 feet or more | Adds 30 feet for each Warlock level        |
| Repelling Blast           | Those with an attack roll             | Shows the push as a note on the spell      |
| Lessons of the First Ones | Origin feats                          | Grants the feat with its own choices       |

A cantrip target must be a Warlock cantrip that the character knows. True Strike counts as dealing
damage by an attack roll, through the weapon attack that it makes. The sheet does not roll that
weapon damage with the spell, so Agonizing Blast appears as a note there.

Eldritch Blast rolls 1d10 for each beam. The sheet states how many beams the character's level
gives; roll the attack and damage once for each.

## Lessons of the First Ones

The granted feat joins `build.featIds`. Skilled adds three picks to the same **Skilled** field that
a Human's Origin feat uses. Magic Initiate gets its own spell choices. A feat that cannot repeat is
unavailable if the species, background, another class or an advancement already grants it. Replacing
the invocation at a level up removes the feat and its choices.

## Pact of the Tome

The Book of Shadows holds three cantrips and two level 1 rituals from any class's spell list. They
are chosen under **Spells & Equipment** and saved in `build.choices`. The form leaves out spells
that the character already has. They are prepared Warlock spells that use Charisma, separate from
the normal limits. **Play → Rest & recovery** changes any of them on a Short or Long Rest.

The book is assumed to be on the character's person. Its use as a Spellcasting Focus and its loss on
death are resolved at the table.

## Spells cast without a slot

Armor of Shadows, Ascendant Step, Fiendish Vigor, Mask of Many Faces, Master of Myriad Forms, Misty
Visions, One with Shadows, Otherworldly Leap and Whispers of the Grave add their spell to the sheet
with a **Cast at will** button. Gift of the Depths gives one free casting for each Long Rest. The
generator reads the spell and the limit from the invocation's text into `grantedCastings`. The spell
needs no preparation and cannot be cast this way with a slot. Conditions such as "on yourself"
appear as guidance after casting.

## When an invocation was gained

Each Warlock level can replace one invocation. A level 2 Warlock can therefore have three
invocations that require level 2. The builder records the latest levels that allow the selection.

## Regenerate the data

Run this after `srd_extract.warlock`, which restores the untargeted invocations:

```sh
PYTHONPATH=extraction .venv/bin/python -m srd_extract.invocation_targets \
  --output packages/content-srd-5.2.1/generated
```
