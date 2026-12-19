# System-specific code audit

Reviewed 2026-12-19 at `72c7c4a` on `data-driven-systems`. The repository contains D&D 0.18.0 and DC20 release 22. The last deployment was `2cd788f` with DC20 release 21.

**The two games share one engine. The host still makes game-specific decisions.** The most consequential ones control campaign targeting, initiative and checks. Adding a third package that uses the current mechanics can still require edits to application code and the Docker build.

**Follow-up after the audit.** [GUMSHOE SRD](../gumshoe-plan.md) now runs as the third package. Its forms, advancement without levels and d6 rolls use the existing interpreters. Its [campaign test](../../apps/web/e2e/gumshoe.spec.mts) verified a sheet with no encounter requests after the server began explicitly reporting descending initiative. That addresses the opt-out part of finding 2. The rest of that finding stays open. The package uses rolled actions, so its d6 tests do not exercise the check defaults in finding 3. Browser registration and Docker still required edits.

The findings below describe the two installed packages at the audited revision. The [Blades in the Dark SRD plan](../blades-in-the-dark-plan.md) adds checks for dice pools and shared crew state.

## What is shared

- [Rules evaluation](../../packages/rules-core/src/engine.ts), [character reading](../../packages/system-workflows/character-document.mjs), [form interpretation](../../packages/system-workflows/guided-form.mjs) and [sheet interpretation](../../packages/system-workflows/sheet-program.mjs) take package data. Both games use the same React form and sheet renderers. I found no separate class editor or dispatch by game ID in those paths.
- A shared implementation of a primitive such as sorting initiative, rolling a die or applying a timed effect is useful. A package must choose when to use it and supply the game rules, labels and limits. The host owns authentication, revision checks, transaction boundaries, storage and rendering.
- Rule names and game vocabulary belong in package data, source extraction and tests. The `@dnd` workspace namespace is a naming issue. Changing it would leave the behavior below intact.

## Findings and acceptance checks

### 1. Targeted actions have one resolution method per game

[Command registration](../../apps/web/scripts/campaign-commands.mjs#L151) checks for `campaign.targetedRolls` once per package and routes every targeted action accordingly. A package defining both a sustained effect and a rolled action sends both through the rolled handler. The [dialog](../../apps/web/src/components/targeted-action-dialog.tsx#L11) accepts integer resource choices, but the [rolled handler](../../apps/web/scripts/campaign-targeted-actions.mjs#L21) accepts only `1` and omits the choice from the proposal. This happens to match [current DC20 healing](../../packages/content-dc20-0.10/rules/targeted.json). The [sustained handler](../../apps/web/scripts/campaign-casting.mjs#L45) passes a spell ID and slot level and always ends the caster’s previous cast.

**Close when** one package can expose both actions. Each declares its own handler, inputs and replacement policy. Submit a valid second resource option and verify its distinct cost and outcome. Reject unavailable choices, stale revisions and invalid targets before writing. Retrying a request must still charge once.

### 2. Encounter controls assume the two installed workflows

The [sheet](../../apps/web/src/components/generated-character-sheet.tsx#L130) treats the absence of a team encounter as descending initiative. The [banner](../../apps/web/src/components/generated-character-sheet.tsx#L941) and [tracker](../../apps/web/src/components/generated-character-sheet.tsx#L1050) require the literal section ID `combat`. The [team presenter](../../apps/web/src/lib/team-encounter-presentation.ts#L185) sets the advantage range and Natural 20/1 choices. The [server](../../apps/web/scripts/campaign-team-encounter.mjs#L98) names Encounter DC even though the package supplies a difficulty label. [Timing errors](../../apps/web/scripts/campaign-action-timing.mjs#L34) suggest Reaction and Held Action regardless of which options exist.

**Close when** a package can omit encounters without showing a tracker or polling for one. A renamed view must open from the banner. Change the difficulty label, available timing choices and critical faces in data and check the GM controls, failed submissions and shared roll feed. Keep the reusable turn-order algorithms.

### 3. Browser and server each define check behavior

[Sheet checks](../../apps/web/src/lib/declared-sheet.ts#L79) use the [d20 roller](../../apps/web/src/lib/dice-roll.ts#L94). The [result display](../../apps/web/src/components/sheet-roll-result.tsx#L17) defaults to critical on 20 and fumble on 1. The [DC20 sheet](../../packages/content-dc20-0.10/sheet/base.json#L13) and [campaign server](../../apps/web/scripts/campaign-rules.mjs#L86) independently calculate stacked advantage and cap it at ten. The server reads the check’s die size. The local check always rolls d20. Free-form dice and ordinary pools already support other sizes.

**Close when** a single package proposal and resolution path gives identical results for fixed dice locally and in a campaign. Test the [Blades d6 pools](../blades-in-the-dark-plan.md#character-and-roll-acceptance-checks), including a zero-die double six, and both current games’ advantage rules. Keep animation and random number generation outside rule evaluation.

### 4. Shared UI still contains game copy and old styles

The [form](../../apps/web/src/components/creation-form.tsx#L28) calls every searchable choice a spell. [Alternative dice pools](../../apps/web/src/components/generated-character-sheet.tsx#L967) always say damage. [Page metadata](../../apps/web/src/app/layout.tsx#L6) describes only D&D. The [stylesheet](../../apps/web/src/app/globals.css#L3332) retains selectors such as `.campaign-bless-dialog` with no matching source markup. The [dice preference channel](../../apps/web/src/components/campaign-dice-panel.tsx#L27) has a D&D name but is used for both systems.

**Close when** tools and non-damage pools have accurate visible and accessible labels. Supply package copy or use a neutral default. Verify both games at desktop and narrow widths before removing unused styles.

### 5. Installation and release verification still depend on handwritten lists

[Release discovery](../../apps/web/scripts/system-releases.mjs#L51) scans disk. The [browser registry](../../apps/web/src/lib/installed-packages.mjs) explicitly imports two manifests, the [server](../../apps/web/scripts/campaign-rules.mjs#L113) also requires registry membership, the [CLI](../../apps/cli/src/index.ts#L47) searches generated manifests and [Docker](../../Dockerfile#L33) copies two directories. The [web build](../../apps/web/src/lib/server-data.ts#L26) loads all 13 demo characters, all D&D, even on the route that discards them.

The eight package `index.mjs` files assemble data. They contain no class algorithms, but their selections and ordering affect what runs. [Release digests](../../apps/web/scripts/system-releases.mjs#L34) cover listed JSON, excluding that assembly, creation and sheet programs. The [coverage test](../../apps/web/src/lib/system-releases.test.ts#L57) also names both packages. A passing pin check alone cannot establish identical behavior.

**Close when** one declarative inventory drives package assembly, build output, CLI and server discovery. Add and remove the Blades SRD package in an isolated build without editing shared source or Docker instructions. Verify pins change for behavior-changing assembly or rule changes and remain stable for a rebuild. State explicitly which presentation-only changes are excluded.

### 6. Shared content validation still embeds SRD conventions

The [shared schema](../../packages/content-schema/src/index.ts#L20) exports D&D feat categories, six abilities and spell rules. Some exports serve authoring and tests only. The [actual package loader](../../apps/web/scripts/campaign-rules.mjs#L25) parses [reference editions](../../packages/content-schema/src/index.ts#L232) restricted to 2014 and 2024 and [authoring records](../../packages/content-schema/src/index.ts#L295) restricted to three feature kinds and levels 1–20. Entity bodies and character documents are already extensible.

**Close when** the common format validates identity, provenance and structure while package-specific schemas validate game fields. Load a different reference edition and a level-free record through the CLI and server. Keep negative tests for malformed SRD records.

## Evidence and limits

I searched 118 tracked source, configuration and CSS files under the apps and shared packages, then reviewed the two packages’ entry points, relevant JSON, Docker packaging and test coverage. I excluded fixtures, generated data, the vendored dice library and extraction tooling from the shared-code scan. This was a source audit with focused tests, without a full third-system installation or a browser run.

The following command passed 66 tests across seven files.

```sh
node_modules/.bin/vitest run system-neutral-code character-document system-releases dc20-releases team-encounter package-forms package-formulas --maxWorkers=3
```

Four temporary probes confirmed current behavior. They were removed after the run so the test suite would not enshrine these defects.

| Input                                                                    | Observed result                  |
| ------------------------------------------------------------------------ | -------------------------------- |
| Render a searchable Tools choice with `FormFields`                       | Search eligible spells           |
| Validate a targeted roll with a resource named `power`                   | Accepted 1, rejected 2           |
| Register two presentations with both targeting mechanisms installed      | Both received the rolled handler |
| Render the GM override with renamed teams and no critical faces supplied | Natural 20 and Natural 1         |

The [neutral-code test](../../apps/web/src/lib/system-neutral-code.test.ts) searches selected names and field patterns. It omits the content schema, CSS and packaging and cannot detect policies expressed through numbers or generic names. Keep the scan as a quick check. Exercise the shared engine, generated UI and campaign service with the [Blades milestone](../blades-in-the-dark-plan.md#first-playable-milestone). Retain focused tests for initiative and mixed targeting handlers that this game does not exercise.
