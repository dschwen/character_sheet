# Wild Shape

A Druid records the Beast forms that they know, assumes one with the Wild Shape action, and plays with
its statistics until the form ends. No code knows about Druids: the content data describes the choice,
the action and the status, and `packages/content-srd-5.2.1/rules/forms.json` applies any status that
assumes a form.

## Stat blocks

`extraction/srd_extract/animals.py` reads the Animals section (pages 344–364) into 95 `creature`
entities, 90 of them Beasts. `creatureBodySchema` validates them. Attacks and saving throws with damage
are structured; every trait and action also keeps its full text.

## Known forms

| Druid level | Known forms | Maximum CR | Fly Speed |
| ----------- | ----------- | ---------- | --------- |
| 2           | 4           | 1/4        | No        |
| 4           | 6           | 1/2        | No        |
| 8           | 8           | 1          | Yes       |

- The class data has a `knownFormsChoice` with 64 options. `optionMinimumLevels` gives the first Druid
  level of each option. The extractor derives it from the stat block and checks the Beast Shapes table.
- The builder starts with the four recommended forms. Level up adds forms but keeps the earlier ones.
- `restChange` allows one replacement on a Long Rest, in **Play → Rest & recovery**.
- A swarm is not offered, because its stat block is a Swarm of Beasts rather than a Beast.

## The action

Wild Shape spends a use, gives Temporary Hit Points equal to the Druid level and starts the status with
the selected form. The action states the duration in hours. Using it again in a form changes the form.

## The assumed form

| From the form                                                      | Kept by the character                           |
| ------------------------------------------------------------------ | ----------------------------------------------- |
| Strength, Dexterity and Constitution, Armor Class, size and Speeds | Hit Points, Hit Dice and their maximum          |
| Senses, resistances and attacks                                    | Intelligence, Wisdom and Charisma               |
| Skill and save proficiencies, with the character's own bonus       | Class features, languages, feats, proficiencies |
| A skill, save or Initiative modifier that is higher than their own | Concentration on an earlier spell               |

- Species traits such as Darkvision and resistances do not work in a form.
- Spells cannot be cast, including the actions of features that cast a spell.
- **Assumed form** on the Play tab shows the stat block. **Equipped items** states whether the equipment
  is merged (no effect) or worn. The engine cannot judge whether a Beast can wear an item.
- Extra damage with a condition, such as a Boar's charge, is a damage choice of the attack. An action with
  a saving throw, such as Constrict, has its own roll.
- The form ends with **Leave the form**, the Incapacitated condition, 0 Hit Points, death or a Long Rest.

## Table decisions

The end of the duration, the timing of the Bonus Action, traits such as Pack Tactics, conditions that an
attack imposes, and whether equipment falls, merges or fits the form.
