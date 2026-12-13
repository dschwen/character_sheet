# Languages

Every character knows Common and two standard languages of the player's choice (SRD page 20). Class
features add more:

| Source                  | Languages                                 | SRD page |
| ----------------------- | ----------------------------------------- | -------- |
| Druid, Druidic          | Druidic                                   | 42       |
| Ranger 2, Deft Explorer | Two from the standard and rare tables     | 59       |
| Rogue, Thieves’ Cant    | Thieves’ Cant and one from the two tables | 62       |

A later class grants the same languages as a starting class.

Creation and level up offer the choices under **Proficiencies**. They leave out languages the
character already knows. Level up asks only for a newly granted choice and keeps the earlier ones.
The sheet lists every known language under **Overview → At a glance**.

A save records the choices in `build.languageChoices`, by the rule or feature that grants them. A
missing, repeated or ineligible choice is an error. Secret messages and the dialects of Primordial
are resolved at the table.

## Regenerate the data

The grants are read from the text of each feature, and the catalog from the two tables:

```sh
.venv/bin/python -m srd_extract.pipeline \
  --source sources/wotc-srd-5.2.1-en/8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87/source.pdf \
  --out generated/extraction/srd-5.2.1-languages --pages 20
PYTHONPATH=extraction .venv/bin/python -m srd_extract.languages \
  --extraction generated/extraction/srd-5.2.1-languages \
  --output packages/content-srd-5.2.1/generated
```
