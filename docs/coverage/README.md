# Rules coverage

Generated from the current package by `python -m srd_extract.coverage`.

Counts describe loaded entities, not completeness of SRD extraction. Builder limits describe implemented workflows, not semantic review approval. Proposed rules remain unverified until separately reviewed. AUTHORED records are out-of-SRD edition references attributed separately and are never presented as SRD content (see docs/adr/0013).

| Status | Loaded entities |
| --- | ---: |
| UNCLASSIFIED | 0 |
| TEXT_ONLY | 0 |
| STRUCTURED | 1080 |
| EXECUTABLE | 0 |
| TESTED | 0 |
| VERIFIED | 0 |
| AUTHORED | 2 |

## Implemented single-class builder and advancement limits

| Class | Minimum level | Maximum level |
| --- | ---: | ---: |
| Barbarian | 1 | 12 |
| Bard | 1 | 12 |
| Cleric | 1 | 12 |
| Druid | 1 | 12 |
| Fighter | 1 | 12 |
| Monk | 1 | 12 |
| Paladin | 1 | 12 |
| Ranger | 1 | 12 |
| Rogue | 1 | 12 |
| Sorcerer | 1 | 12 |
| Warlock | 1 | 12 |
| Wizard | 1 | 12 |

## Review evidence

- Authoring IR records: 86.
- Semantics approved: 0.
- Tests approved: 0.

Passing automated tests is not independent semantic or test-review approval.
Level-20 progression tables do not imply automated level-20 support.
See `docs/rules-engine` for class-specific assisted mechanics and limits.

## Loaded entity families

| Kind | Count |
| --- | ---: |
| background | 4 |
| class | 12 |
| class-feature | 174 |
| class-option | 81 |
| condition | 15 |
| creature | 95 |
| equipment-ammunition | 5 |
| equipment-armor | 12 |
| equipment-gear | 86 |
| equipment-shield | 1 |
| equipment-weapon | 38 |
| feat | 14 |
| language | 19 |
| magic-item | 13 |
| rule | 4 |
| rule-table | 14 |
| species | 9 |
| spell | 339 |
| status | 29 |
| subclass | 12 |
| subclass-feature | 58 |
| subclass-option | 8 |
| tool | 37 |
| weapon-property | 3 |

## Out-of-SRD edition-reference records

Pinned-source entities: 1080.
Edition-reference records: 2.
Authored from explicitly supplied rules text, never extracted from the pinned source.
See `docs/adr/0013-out-of-source-edition-reference-records.md`.

| Record | Edition reference | Declared source id |
| --- | --- | --- |
| Ritual Caster (2014 PHB variant) (`dnd2014.feat.general.ritual-caster`) | 2014 | phb-2014 |
| Ritual Caster (2024 PHB variant) (`dnd2024.feat.general.ritual-caster`) | 2024 | phb-2024 |

Regenerate after content changes:

```bash
PYTHONPATH=extraction .venv/bin/python -m srd_extract.coverage \
  --output packages/content-srd-5.2.1/generated \
  --markdown docs/coverage/README.md
```
