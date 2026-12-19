# Blades in the Dark SRD implementation plan

**Planned system, 2026-12-19.** [GUMSHOE](gumshoe-plan.md) already exercises level-free creation and sheets without initiative. Use Blades to verify that a package can define character creation without levels, play without an initiative tracker, interpret a pool of dice and share a crew across players. The [host audit](audits/system-specific-code-2026-12-19.md) remains open.

## Source and scope

Use the [requested Markdown SRD](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/main/Blades-in-the-Dark-SRD.md) by John Harper, One Seven Design. The [reviewed revision](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/f141ed2c4ed8061b6833a57e37a314a03e4166ce/Blades-in-the-Dark-SRD.md) is `f141ed2c4ed8061b6833a57e37a314a03e4166ce`. SHA-256 of the raw Markdown is `25a43a32ebccee0d5708ac6c0021c2755f9701b6d3ad8eb5241bb46785f47cfd`. Record the heading and line range for each imported rule. Keep the source revision separate from our package version. Follow the [publisher’s attribution guidance](https://bladesinthedark.com/licensing) and [repository notice](https://github.com/amazingrando/blades-in-the-dark-srd-content#licensing) for the SRD under CC BY 3.0.

The [character](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/f141ed2c4ed8061b6833a57e37a314a03e4166ce/Blades-in-the-Dark-SRD.md#character-playbook) and [crew](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/f141ed2c4ed8061b6833a57e37a314a03e4166ce/Blades-in-the-Dark-SRD.md#crew-playbook) sections include templates, examples and placeholders. Start with editable, table-defined playbooks using those templates. Track the source of each starting rating, ability, item and XP trigger. Leave unspecified track sizes configurable, including stress and XP. Require a verified source and a separate content review before shipping complete named playbooks or setting material. Label the scope in the picker.

## First playable milestone

Two players join a pinned campaign and create scoundrels. One chooses Prowl. The GM sets position and effect. The other player agrees to assist. Both see the same physical dice, outcome and stress costs. The GM confirms progress on a shared clock. A player resists a consequence. Reloading either sheet restores the same state. The campaign never opens an initiative tracker.

Build this in the following order. Use shared controls and package formulas throughout. Keep system IDs, rule names, copy and limits out of host branches.

1. **Install and create.** Generate the browser, server, CLI and Docker inventory from declarative manifests. Support a Markdown source, records without character levels, package-owned demo characters and an omitted encounter policy. Use the [existing document](../packages/system-workflows/character-document.mjs) and [generated forms](../packages/system-workflows/guided-form.mjs). Store identity, heritage, background, playbook, ratings, ability, friend, rival and vice in the build. Store mutable tracks and gear use in state. Validate import, edit and server saves against the same package rules.
2. **Roll locally and in campaigns.** Send a typed request through the shared action path. The engine computes the physical pool and interprets every face. Preserve the signed pool size through resolution. The host validates counts and faces. Online, the server rolls once and the client animates the returned faces. Persist faces, kept result, outcome label and costs together. Local play uses the same proposal and resolver. A numeric feed total can hold the kept face, but the UI must display the outcome too.
3. **Record consequences.** Let the GM specify the fictional consequence and whether resistance avoids or reduces it. Apply stress, trauma, harm, armor use and XP using rules data. Bind resistance to one consequence so a replay cannot resolve it twice. Track stress relief with a floor of zero. When the track fills, record a trauma choice and the character leaving the conflict. Reset stress on return. Test retirement or prison after the fourth trauma. See [Stress & Trauma](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/f141ed2c4ed8061b6833a57e37a314a03e4166ce/Blades-in-the-Dark-SRD.md#stress--trauma) and [Resistance and Armor](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/f141ed2c4ed8061b6833a57e37a314a03e4166ce/Blades-in-the-Dark-SRD.md#resistance-and-armor).
4. **Share a clock and assist.** Add the shared record and participant approval described below. Confirm the helper’s cost and the actor’s push in the same command as the roll. Render the clock using a reusable bounded track. Record the GM’s agreed ticks separately from the roll. Test across two sessions, through reconnect and after a stale write.

### Character and roll acceptance checks

[Creation](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/f141ed2c4ed8061b6833a57e37a314a03e4166ce/Blades-in-the-Dark-SRD.md#character-creation) starts with three playbook dots. Allocate one each for heritage and background and two freely. Validate seven total and the initial cap of two per action unless a declared exception applies. Derive each [attribute](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/f141ed2c4ed8061b6833a57e37a314a03e4166ce/Blades-in-the-Dark-SRD.md#actions--attributes) by counting its distinct rated actions. Prowl 1 and Skirmish 2 give Prowess 2. Test that changing a playbook removes its dependent grants. XP advancement adds an ability or an action dot through the same form system.

For [action rolls](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/f141ed2c4ed8061b6833a57e37a314a03e4166ce/Blades-in-the-Dark-SRD.md#action-roll-1), record goal, action, position, effect and modifiers. One helper can spend one stress for one die. A bonus die from a push costs two stress and excludes a bonus die from a bargain. A push for effect is a separate choice. A desperate action marks attribute XP even on a poor roll. Leave the interpretation of consequences to the table.

The [pool rule](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/f141ed2c4ed8061b6833a57e37a314a03e4166ce/Blades-in-the-Dark-SRD.md#rolling-the-dice) needs the count of sixes. A single kept face loses that information. These are fixed inputs for local, server and feed tests.

| Final pool | Physical dice | Kept | Action result | Stress change if resisting |
| ---------- | ------------- | ---- | ------------- | -------------------------- |
| −1         | 5, 2          | 2    | Bad           | +4                         |
| 0          | 6, 6          | 6    | Full          | 0                          |
| 1          | 3             | 3    | Bad           | +3                         |
| 2          | 4, 1          | 4    | Partial       | +2                         |
| 3          | 2, 5, 3       | 5    | Partial       | +1                         |
| 3          | 6, 2, 6       | 6    | Critical      | −1                         |

Resistance succeeds regardless of the action band. The stress column describes a separate resistance roll with those same faces. Each type of roll interprets the pool in its own way.

### Verified formula example

A temporary test passed this JSON as a single part to [`openRules`](../packages/rules-core/src/engine.ts). It checked the physical pool, kept face, result band and resistance delta for all 1,626 ordered face combinations at signed counts −1 through 4. This proves formula support only. Move the example and exhaustive tests into the package during implementation. Validate the pool before calling the result formula and apply the delta only on resistance.

```json
{
  "definitions": {
    "pool(count)": {
      "diceSize": 6,
      "diceCount": "=count > 0 ? count : 2",
      "keep": "=count > 0 ? 'highest' : 'lowest'"
    },
    "result(count, dice)": {
      "$let": {
        "face": "=count > 0 ? max(...dice) : min(...dice)",
        "critical": "=count > 0 && dice.filter(die => die == 6).length >= 2"
      },
      "kept": "=face",
      "band": "=critical ? 'critical' : face == 6 ? 'full' : face >= 4 ? 'partial' : 'bad'",
      "resistanceStressDelta": "=critical ? -1 : 6 - face"
    }
  }
}
```

## Campaign data and permissions

- **Shared record.** Start with one crew per campaign as a product choice. Store a package-defined document with its own revision, keyed by campaign, record type and ID. Its rules come from the campaign pin. Keep membership and edit authority on the server. Crew resources and clocks survive character replacement. Export the record with a campaign backup. A personal character export carries no other member’s state.
- **Authority.** Initially let the GM manage shared tracks and players propose changes. A helper authorizes their own cost against a specific pending action and revisions. Recheck membership, ownership, availability and revisions on resolution. Reject a second helper, withdrawn approval or a changed cost. A player cannot spend another player’s stress by targeting them.
- **Delivery.** Extend [campaign commands](../apps/web/scripts/campaign-commands.mjs) to validate shared record revisions alongside sheet revisions. Commit all affected documents, dice, feed entry and retry receipt in one transaction. A retry returns the original result. A stale or cross-campaign reference changes nothing. Refresh shared panels via SSE with polling fallback. Offline play can roll locally. Never replay a local roll as an approved multiplayer cost.
- **Clocks.** Support [4, 6 and 8 segments](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/f141ed2c4ed8061b6833a57e37a314a03e4166ce/Blades-in-the-Dark-SRD.md#progress-clocks), completion, reversal and multiple independent clocks. Suggest ticks from [effect](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/f141ed2c4ed8061b6833a57e37a314a03e4166ce/Blades-in-the-Dark-SRD.md#effect) and ask the GM to confirm the actual progress. A completed clock need not advance a round.

## Further milestones

| Milestone            | Package behavior and verification                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Crew and advancement | [Create a crew](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/f141ed2c4ed8061b6833a57e37a314a03e4166ce/Blades-in-the-Dark-SRD.md#crew-creation) with type, reputation, lair, hunting grounds, upgrades and contacts. Verify Tier 0, strong hold, 0 rep and 2 coin before spending. Track [crew and PC advancement](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/f141ed2c4ed8061b6833a57e37a314a03e4166ce/Blades-in-the-Dark-SRD.md#advancement) independently.                                                                                                                                                                                       |
| Scores and teamwork  | Support [planning, engagement and flashbacks](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/f141ed2c4ed8061b6833a57e37a314a03e4166ce/Blades-in-the-Dark-SRD.md#planning--engagement), fortune rolls and declaring gear against load during a score. Allow flexible movement between phases. For a [group action](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/f141ed2c4ed8061b6833a57e37a314a03e4166ce/Blades-in-the-Dark-SRD.md#teamwork), keep each participant’s result separate, take the best outcome and charge the leader once per participant whose best result was 1–3. Two sixes from different ordinary successes cannot form a critical. |
| Downtime             | Track payoff, [heat and wanted level](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/f141ed2c4ed8061b6833a57e37a314a03e4166ce/Blades-in-the-Dark-SRD.md#heat), entanglements and [activities](https://github.com/amazingrando/blades-in-the-dark-srd-content/blob/f141ed2c4ed8061b6833a57e37a314a03e4166ce/Blades-in-the-Dark-SRD.md#downtime-activities). Test 7 heat plus 4 becoming 2 heat and one additional wanted level. Check the normal two activities, wartime reduction, paid extras, training limits, recovery and vice.                                                                                                                                          |
| Additional rules     | Review factions, claims, cohorts, incarceration, rituals, crafting and ability exceptions against the pinned source. Keep unresolved table decisions visible. Maintain a coverage list separating automated, assisted and missing rules.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## Release checks

Run the first milestone at desktop and narrow widths, with browser-only and signed-in characters. Test creation, editing, advancement, export, re-import, CLI evaluation, campaign assignment, backup restore and account switching. Verify the package can be added or removed through data alone in an isolated build. Existing unavailable pins must retain their download path. Check both installed games for regressions, including D&D sustained effects and DC20 targeted rolls. Blades does not exercise every [audit finding](audits/system-specific-code-2026-12-19.md), so retain focused tests for mixed action handlers and initiative overrides.
