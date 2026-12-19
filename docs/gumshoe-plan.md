# GUMSHOE SRD implementation

**Version 0.1.0** implements modern investigation for a group and a GM. Choose **GUMSHOE SRD** in New character or Create campaign. The [rules package](../packages/content-gumshoe-srd/) supplies data for the existing form, sheet, engine and command interpreters. There is no initiative queue for this profile. The GM runs turn order and adjudicates unusual hazards, including special Health checks.

The source is the supplied _GUMSHOE SRD_, version 3, December 2024, 303 pages. The [manifest](../packages/content-gumshoe-srd/generated/manifest.json) records the PDF digest. The [notice](../packages/content-gumshoe-srd/NOTICE.md) and the sheet's Case file include Pelgrane Press's attribution. The repository includes authored data and summaries. The attachment stays outside the package.

## Using the sheet

- **Profile** offers an editable private investigator and a blank build with one free Health. Choose the regular player count, excluding occasional players. The SRD leaves the list to the designer. This profile selects 40 investigative abilities in three groups and 13 general abilities, with page references in the [catalog](../packages/content-gumshoe-srd/rules/catalog.json).
- **Investigative** grants 32, 24, 22 or 20 points for 2, 3, 4 or 5+ regular players. **General** grants 60 points plus free Health. The second-largest general rating must be at least half the largest. Unused points carry forward. In Edit character, enter the cumulative sessions played by this investigator in completed cases. Each grants two points usable in either group (pp. 7–9, 37, 80).
- **Investigation** lists rated abilities even after all points are spent. Describe a relevant use to the GM for core information. Spend for extra benefits only. The GM provides clues and judges applicability (pp. 47–51).
- **General** resolves a d6 plus points committed before the roll. Meeting the difficulty succeeds. Set difficulty to zero to leave the outcome to the GM. Spend only records a fixed cost. A depleted pool still allows a test at a positive rating (pp. 51–54).
- **Combat** uses Shooting or Scuffling against the target's hit threshold. Select a weapon and roll damage on a hit. Damage bottoms out at zero before armor. Point blank firearm choices include the +2 bonus. Untrained combat applies −2 damage and flags firearm mishaps. The table handles declarations, targets, armor and applying damage (pp. 58, 63).
- **Health** tracks hurt, serious wounds and death. Roll consciousness below zero against the deficit before strain. The sheet applies the hurt penalty, restricts spending and blocks fighting when seriously wounded. Self aid charges Medic. When another player helps, they pay on their sheet and the recipient records treatment or stabilization. Record bleeding every 30 minutes until stabilized. Confirm hospital discharge after the required days, then full recovery the next day. This profile rounds half Health up on discharge (pp. 59–60).
- **Refresh pools** restores each listed physical ability after 24 hours without spending it. New case restores investigative and remaining general pools. Health recovers separately. Players confirm elapsed time (pp. 75–76).
- **Case file** holds notes visible to everyone with access to the character. Keep hidden GM information elsewhere.

## Verification and remaining work

[Engine and form tests](../apps/web/src/lib/gumshoe.test.ts) exercise budgets, advancement, validation, roll outcomes, injuries and refresh. [Browser tests](../apps/web/e2e/gumshoe.spec.mts) cover local play, reload, campaign assignment, server rolls, replay protection and the absence of encounter requests on desktop and narrow screens.

1. Add party coverage and shared case records with explicit GM visibility. Check that a player cannot see unpublished clues.
2. Model cooperation, piggybacking, contests, two-character treatment and attacks with revision checks for every affected sheet. Keep the GM in charge of fictional consequences.
3. Add optional rules as separate profiles, starting with Stability and psychological recovery. One-2-One and QuickShock need their own creation, test and consequence data.
4. Include this package in the [host cleanup](multi-system-plan.md#next-steps). Browser registration and Docker inclusion still require explicit entries. Blades remains the test for multi-die outcomes, stress and shared crew records.
