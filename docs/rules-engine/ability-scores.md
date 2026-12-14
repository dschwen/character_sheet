# Ability scores at creation

The builder offers the three methods of SRD page 21 on the **Abilities** step:

| Method         | Scores                                      | Check                                        |
| -------------- | ------------------------------------------- | -------------------------------------------- |
| Standard array | 15, 14, 13, 12, 10, 8                       | Each score is used once. A choice swaps two. |
| Point buy      | 8 to 15, at the costs of the SRD table      | The total is at most 27 points.              |
| Rolled scores  | 3 to 18, four d6s without the lowest, typed | The range only. The table rolls the dice.    |

A new character starts with the standard array in the order that the SRD suggests for its class. A
change to a stricter method keeps scores that fit it and otherwise returns to that suggestion.
Background increases come on top. They are listed on the background card and chosen on the same step.

The method belongs to the builder and is not saved. The limits therefore apply to creation only: an
imported character is checked by the rules engine, which does not know how its scores were made.

## Descriptions in the builder

- Feature options show their rules text from the SRD. Beast forms show statistics, and Druid lands
  list their spells by level.
- Background cards list ability scores, feat, skills and tool.
- Class cards take primary ability and complexity from the Class Overview table (page 19). The SRD has
  no introduction for a class, so the sentences above them are our own. They live in `classSummaries`
  of the [creation catalog](../../packages/content-srd-5.2.1/creation/catalog.json).

## Regenerate the data

```sh
.venv/bin/python -m srd_extract.pipeline \
  --source sources/wotc-srd-5.2.1-en/8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87/source.pdf \
  --out generated/extraction/srd-5.2.1-ability-scores --pages 19,21
PYTHONPATH=extraction .venv/bin/python -m srd_extract.ability_scores \
  --extraction generated/extraction/srd-5.2.1-ability-scores \
  --output packages/content-srd-5.2.1/generated
```
