# Campaign multiplayer

## Goal and first release

Players keep the local character generator and sheet. A campaign groups people and character copies under a GM. Shared play uses the existing deterministic rules engine on the server. The browser can use the same engine to preview a result.

The first implementation adds provisioned accounts, sign-in and sign-out, campaign creation, single-use invitations, a member roster and server-stored character imports. Members can refresh the roster and download complete campaign sheets. The owner of an imported copy is the authenticated importer. The copy receives a new ID and independent state. A campaign accepts a given local character ID once per owner. Later local edits stay on the local sheet. Campaign members can see every imported character document, including its build and inventory.

### Docker production service

Follow [Docker deployment and recovery](docker-deployment.md) for the current service, including administrator commands. The host's previous systemd database is an offline rollback copy. Run production CLI commands with `docker compose exec campaign node apps/web/scripts/campaign-cli.mjs` in place of `pnpm campaign`.

### Run locally for development

Use Node 24 and run these commands from the repository root after installing workspace dependencies. Build the workspace once and again after code or content changes.

```sh
pnpm build
pnpm campaign create-user Morgan
pnpm campaign create-user River
CAMPAIGN_HOST=127.0.0.1 CAMPAIGN_ORIGIN=http://127.0.0.1:9991 pnpm campaign
```

The create-user command prints a private legacy access key once. Open `http://127.0.0.1:9991` and choose **Sign in → Sign in with a legacy access key** in the top-right corner. For new players, use an account invitation as described below. The GM creates a campaign and sends the player a separate single-use campaign invitation. The player signs in, opens **Campaigns** from their account menu, and joins with that code. They can assign a character from **My characters**. Use **Refresh roster** to see changes from other players.

The server operator can replace a lost key with `pnpm campaign rotate-key "River"`. It prints a new key and signs that user out everywhere. Use `pnpm campaign revoke-sessions "River"` to sign them out while preserving their current key. Both commands use the host's `CAMPAIGN_DATA_DIR`. Characters, roll history, and dice preferences stay with the account.

The GM can open **Manage campaign members** on the roster to remove a member or transfer the GM role. Removal ends campaign access and leaves the member's characters and rolls with the campaign. A new invitation can restore the member's access. After transfer, the former GM becomes a player.

### Manage accounts and characters

Account creation requires a single-use admin invitation. An operator promotes an existing account with `pnpm campaign make-admin USERNAME`, using the same database as the service. On a fresh install, create the first account with `pnpm campaign create-user USERNAME`, promote it, then sign in with its printed key. Enable an authenticator and manage sessions from **Account security**.

Open **Admin** from the account menu, select **Invite a new user**, and share the registration link privately. The recipient chooses a username and password. The invitation expires in 24 hours. **Reset password** creates a single-use link valid for one hour. Redeeming it revokes older sessions and switches legacy accounts to password sign-in. Admins can delete accounts after their GM campaigns are transferred or deleted. Deletion revokes access and deletes private characters. Existing campaign-owned sheets and roll history remain available to the campaign.

Use **Switch character** at the top of the sheet to open a personal or campaign character from your account. **New character** and **Import JSON** add to that library automatically when you are signed in and connected. The header also has controls to edit or delete the open sheet.

Choose **D&D 5e (2024)** or **DC20 Beta 0.10** when creating a campaign. The roster shows the system and pinned package version. A campaign accepts characters from its system and edition. DC20 campaigns include the roster, live character sheets, and shared rolls. DC20 has its own team initiative and turn order. Both trackers support timed conditions. D&D supports shared Bless. DC20 supports shared Heal and Mass Heal.

The server holds the primary character library. A character created, imported, or edited in the browser before sign-in stays available in the switcher and uploads when you sign in. The upload is safe to retry and keeps the same server identity. Unedited sample sheets stay available in the sample picker.

Open **Campaigns → My characters** from the character manager or from an open sheet. Choose a campaign you belong to and select **Assign** beside the character's name. This moves the same sheet and preserves its saved state. When you move the open sheet, the app waits for its edits to sync and reopens it at the new location. **Unassign** returns it to the owner's private list. The owner or GM can delete a campaign character. A GM can delete a campaign from its roster. That removes the campaign's history and returns its remaining character sheets to their active accounts.

The campaign process serves the static web build and the API on the same origin. Sessions expire after seven days, invitations after 24 hours. Account keys, session tokens, and invitation codes are stored as hashes. The server controls membership and derives the acting user from an HTTP-only session cookie.

SQLite provides transactional persistence for one server process. The default data directory is `.campaign-data/`; override it with `CAMPAIGN_DATA_DIR`. Keep it outside the static export. To back it up, stop the server and copy the whole directory, or use SQLite's online backup facility. The static-only deployment continues to support local characters.

### Alternative standalone systemd service

The service listens on HTTP at `0.0.0.0:9991` and uses `https://rpg.schwen.de` as its public origin. Set these environment variables to change the deployment.

| Variable            | Default                 | Purpose                                                                                     |
| ------------------- | ----------------------- | ------------------------------------------------------------------------------------------- |
| `CAMPAIGN_HOST`     | `0.0.0.0`               | Listener address                                                                            |
| `CAMPAIGN_PORT`     | `9991`                  | Listener port. `PORT` remains a fallback.                                                   |
| `CAMPAIGN_ORIGIN`   | `https://rpg.schwen.de` | Browser origin for sign-in and API requests. HTTPS enables Secure session cookies.          |
| `CAMPAIGN_DATA_DIR` | `.campaign-data/`       | Directory containing the SQLite database. The systemd unit uses `/var/lib/character-sheet`. |

The systemd unit assumes a built checkout at `/opt/character_sheet`, a `character-sheet` service user and group, and Node 24 available on the service's `PATH`. Install `deploy/character-sheet.service` in `/etc/systemd/system/` and copy `deploy/campaign.env.example` to `/etc/character-sheet/campaign.env`. Then run `sudo systemctl daemon-reload` and `sudo systemctl enable --now character-sheet.service`. Restart the unit after changing the environment file. Run account and rules maintenance from the checkout as the service user with the same data directory.

The user-level unit in `deploy/character-sheet-user.service` uses the checkout at `~/Programs/character_sheet`, the Node 24 executable at `~/.local/lib/character-sheet/runtime/bin/node`, and `~/.local/state/character-sheet` for SQLite. Before first launch, create the state directory with mode `0700` to keep the database separate from configuration. Install the unit as `~/.config/systemd/user/character-sheet.service` and put any environment overrides in `~/.config/character-sheet/campaign.env`. Use `systemctl --user` to enable, start, or restart it. Enable linger for that account to run the service after boot and logout.

Terminate TLS at the reverse proxy and forward the full site to `http://127.0.0.1:9991` when the proxy shares the host. A separate proxy uses the service host's private address. Preserve the browser's `Origin` header, and disable buffering on Server-Sent Event endpoints so campaign updates are delivered as they arrive. Allow an idle timeout longer than the 15-second heartbeat.

### Edit a campaign character

The owner and GM can choose **Edit campaign sheet** on the roster. It opens a separate tab with the usual character sheet controls and saves changes automatically. **Save to campaign** sends a pending change immediately. Other members can download the latest saved character.

Each editor opens a specific revision. Clean sheets refresh automatically when another editor saves. While you have unsaved edits, the sheet keeps your draft and displays the newer revision. Export the draft or choose **Reload saved sheet** to discard it and work from the latest revision. The server still checks for conflicts on every save.

Open campaign and personal sheets listen for revision changes over Server-Sent Events. The stream sends the current revision on every connection, so a returning tab catches up even if it missed several changes. When the stream is unavailable, the sheet checks every five seconds and retries the stream. Pending edits stay in the browser across tab closes and sync after reconnecting to the same account. An edit based on an older server revision stays available as a draft for review. The campaign host sends heartbeats every 15 seconds and sets headers to prevent proxy buffering. Configure reverse proxies to stream `/api/campaigns/.../edit/events` and allow idle connections longer than the heartbeat interval.

Each campaign pins its system, edition, package version, engine version, and SHA-256 rules digest. The digest covers the data files of the pinned release, as listed in each system’s `releases.json`. Code and dependency updates leave it unchanged. Recorded behavior snapshots cover the code that interprets the data. At import and save, the server validates the document against the installed package for that campaign. If the installed build differs from the pin, the roster and downloads remain available. Imports and editing require the matching build. The editor also checks that its static web build agrees with the server.

### Cast Bless on campaign characters

Bless was the first spell implemented with automatic effects across campaign sheets. On the caster's campaign sheet, open **Play**, find the prepared **Bless** spell, and choose **Cast**. Pick a spell slot and recipients, then confirm range and the material component at your table. A first-level slot covers up to three targets. Each higher slot level adds one. The server checks every sheet's revision and commits the slot, concentration, and recipient effects together. Open campaign sheets update automatically. Each recipient sees which caster supplied Bless. Multiple active sources grant one d4 on an eligible roll.

Use **Play → Concentration → End** and **Save to campaign** to end a casting early. Ending or replacing concentration removes that casting's effects. Recipients see the change while connected or when their sheet reconnects. The optional round clock can also expire the spell.

### Cast Heal on DC20 campaign characters

Open **Spellcasting** on the caster’s campaign sheet. The Cleric casts from **Known spells** and the server checks the saved spell loadout. For **Heal**, choose a living target within five spaces. The base cast spends 1 AP and 1 MP. For **Mass Heal**, choose the living creatures in a two-space-diameter sphere within five spaces. Mass Heal spends 2 AP and 1 MP. Both actions use one DC 15 Spell Check per cast, cap each recipient’s healing at their own HP maximum, and refresh all affected sheets. Each Spell Check appears once in the campaign roll history.

Confirm the caster can act. Handle placement, enhancements, situational modifiers, and critical-failure conditions at the table. Choose **As a Reaction** or **Held Action** to act outside the character’s turn. See the [multi-system plan](multi-system-plan.md) for the supported rules.

### Run initiative and advance rounds

The **Initiative tracker** appears on the campaign roster and on each campaign sheet's **Combat** tab. The first **Initiative** roll from a campaign character's sheet adds that character with their total. Later rolls leave the entry and shared dice feed as they were. The GM can edit any initiative score during or between combats. The tracker sorts highest first, with ties in entry order. Re-sorting keeps the active combatant and remembers who has already acted.

**Start combat** opens an empty tracker and displays an **In combat** banner on open campaign sheets and the roster. Players can roll initiative from the banner. The GM can add NPCs and adjust entries during initiative setup, then choose **Begin turns** to start round 1 with the highest initiative. **Next turn** selects the highest-placed combatant who has yet to act, then starts the next round after everyone has acted. **End combat** removes the banner and keeps the results visible until the next start or **Clear initiative**. Outside combat, **Pass round** adds one elapsed round.

**Expire timed statuses as rounds pass** is off by default. When enabled, the round clock expires fixed-duration saved statuses, concentration, and shared spells. A minute equals ten rounds. Statuses already present when enabled are tracked from the current clock if they lack a timer. Turning the option off pauses expiry while the total round count continues. The usual sheet controls handle conditions, turn-relative effects, and timed item uses.

### Run a DC20 encounter

Open the DC20 campaign roster, enter the **Encounter DC**, select the participating characters, and choose **Start combat**. Players roll initiative on their sheets. The server rolls from each character's saved modifiers and sends the results to the tracker and shared dice feed. The GM can record or override a result for a table roll. If at least half of the PCs meet the Encounter DC, the PC team gets the first slot. Otherwise the enemy team starts.

Choose **Begin turns** after all participants have results. Assign PCs to their turns as round one proceeds. PCs with matching initiative can share a slot. Name enemy groups on the enemy slots and skip empty slots when advancing. Later rounds reuse the chosen order. The host refreshes each participating PC's Action Points when combat begins and when that PC's turn ends.

On a character sheet, open **Conditions** to add a source, stacks and remaining rounds. Set rounds to zero for manual removal. **Expire timed statuses as rounds pass** starts off. When the GM enables it, **Next turn** counts down timed conditions once per completed round and clears Surprised at the end of the affected PC's turn. Outside combat, **Pass round** advances timers. With the clock off, players can use **Advance my conditions one round** on their own sheet.

At the start of a turn, use **Ongoing effects** to apply Bleeding and Burning once. If Fire damage needs adjustment, enter the resulting HP directly instead. The round clock never applies this damage.

A successful initiative check grants a one-use Inspiration Die. A natural 20 also grants one use of advantage in round one. Select the benefits to spend in the sheet's roll controls, then choose the check or save. The server rolls and spends the selected benefits together. If the result could not be confirmed, **Retry roll confirmation** checks the original request. The Inspiration Die lasts until combat ends. Unused first-round advantage expires when round two starts.

A natural 1 gives the first incoming attack against that character advantage in round one. After resolving that attack at the table, the GM can mark it resolved on the tracker. When recording a table initiative roll, choose its natural result alongside the total to grant the appropriate benefit.

Use **Delay turn** during a PC's turn. Choose a later PC slot or confirm that the character can see an enemy in a later enemy slot. A delay after the last enemy adds a PC slot when needed. The new position carries into later rounds. The delayed character recovers Action Points when their new turn ends. Other characters sharing the original turn can finish it as usual.

This workflow supports one PC team and one enemy team. Additional teams remain manual.

### Share rolls and choose your dice

Open **Campaign dice** from the roster or a campaign sheet. Rolls made by players from either view appear for every signed-in member, with the roller's name, character when applicable, dice details, and total. Members can roll from the roster before importing a character. D&D and DC20 campaign sheets place the same dice box above their sheet controls. A standalone sheet can use the dice box for local rolls. The feed shows the latest 30 shared rolls and catches up after reconnecting. Each browser tab uses one authenticated event stream for the dice feed, encounter tracker, and sheet updates, with periodic checks when streaming is unavailable.

In **Roll expression**, enter a single die like `d6` or a sum like `2d20+2d8`. Add or subtract a modifier with notation like `4d4+6` or `d20-2`. Commas submit separate totals and feed entries, as in `2d20, 3d8+2`. Choose a die from **Quick roll** to roll it immediately, including percentile dice.

The 3D dice of another member's roll are thrown on every open campaign screen, in the roller's color and d20 texts, and land on the values of the roll. They are replayed from the stored result: the throw is simulated first, then the whole label layout is turned by a rotation of the die so that the face on top shows the rolled value. Opposite faces keep the same total, as on real dice: 7 on a d6, 21 on a d20. Rolls without dice, such as a total entered by hand, appear only in the feed. A tab in the background skips the throw.

GM rolls are secret: only the GM sees them, marked **Secret**. This includes rolls the server makes for the GM, such as spell checks and initiative. Turn on **Show my rolls to players** in the GM's dice box to share them; the choice is kept per campaign and applies to rolls made after it changes. Players' own rolls always appear for everyone.

Set **My dice color** and the text for the 1 and 20 of the d20, then select **Save dice settings**. The settings belong to the account. The color applies to the player's 3D dice and new results in the feed. The d20 texts have up to 24 characters, wrap between words, default to "1" and "20", and appear only on the 3D die; results and rules still use the numbers. Older results retain the color used at the time. The feed displays completed rolls reported by the roller's browser. If the campaign cannot confirm receipt, the app shows the result locally.

### Upgrade an existing campaign to the installed build

Build the workspace, stop the campaign host, and use the same `CAMPAIGN_DATA_DIR` for these commands. The first command lists campaign IDs. The second previews character validation. The third saves a SQLite backup, updates the pin and increments all character revisions in one transaction. Start the campaign host again once the upgrade succeeds.

```sh
pnpm campaign upgrade-rules
pnpm campaign upgrade-rules CAMPAIGN_ID
pnpm campaign upgrade-rules CAMPAIGN_ID --apply
```

## Milestones and acceptance gates

1. **Durable campaigns and identities.** Provision accounts, manage sessions, and persist campaigns, memberships, invitations and character copies. Operator key rotation and session revocation plus GM member removal and transfer are implemented.
2. **Server-managed editing and rules versions.** Owner and GM editing, atomic revision checks, build pins, and server validation are implemented. The rules upgrade command previews validation, backs up SQLite, and changes the pin and character revisions together. Archive the matching build alongside backups. Rehearse restoring both on a clean host. Introduce PostgreSQL and repeat the transaction tests before running multiple application instances.
3. **Cross-character commands.** Bless is implemented on the campaign command endpoint with caster and target revisions, an idempotent receipt, and per-casting recipient effects. The next command types will extend that transaction to healing and save-dependent spells. Add a campaign event stream for delivery.
4. **GM initiative, effect lifetimes, delivery and Undo.** Initiative and a shared round clock are implemented, with optional fixed-duration status expiry. Campaign editors follow the latest sheet revision through SSE with polling and offline recovery. An ordered campaign event history will support Undo through permission-checked compensating commands.
5. **First shared-spell acceptance test.** A Cleric casts Bless on another player's character. Retrying spends a single slot in total. A stale or cross-campaign target rejects the command. The recipient sees one d4 with overlapping sources, and ending both casts removes the bonus when the recipient reconnects.

## Rules ownership

The [data-driven multi-system plan](multi-system-plan.md) defines the target package format, generated encounter controls, shared command interpreter, and migration from the current D&D campaign rules.

### Campaigns without a tracker

[GUMSHOE SRD](gumshoe-plan.md) uses the roster and shared rolls without an encounter policy. The sheet opens an encounter stream only when the server reports a supported initiative policy. The server computes the spend and die result together and returns the same receipt on retry.

### Campaign boards and coverage

A package can supply [roster data](../packages/content-gumshoe-srd/roster.json) for either tool. The server evaluates the coverage formulas against the campaign's stored characters on roster refresh. Members receive group labels and matching character IDs. The roster contains no board entries.

The board has its own SQLite record per campaign. After verifying active membership, the server returns the role-specific view at `/api/campaigns/{id}/board/{role}`. GM writes require the signed-in viewer ID and the current revision. An outdated edit returns HTTP 409. Private edits only advance the GM revision and notify the GM. Publishing, withdrawing or deleting a shared entry advances the public revision and notifies campaign members. The server filters private entries out of the player response. The GM role owns drafts across a transfer. Deleting the campaign cascades to the board.

Each board holds up to 100 entries of 100 title characters and 2,000 body characters. These are notes. A document that affects game rules, such as a crew's resources, needs its own pinned rules and atomic commands.

### Planned shared documents

[Blades in the Dark SRD](blades-in-the-dark-plan.md#campaign-data-and-permissions) needs a shared crew and clocks. Give campaign-owned documents their own revisions and package-defined fields. Use the existing command transaction and receipt to combine approved participant costs and a roll. Test two owners, a GM, retries, stale changes and reconnects. A campaign without initiative must work without a tracker. This is planned work. The installed system choices remain D&D and DC20.

### Campaign data and command boundaries

| Record                                | Authority and lifecycle                                                                                                                                                                                                                                           |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| User, session, invitation, membership | The server provisions identities and authenticates requests. A GM invites players. Session expiry and membership are checked on access.                                                                                                                           |
| Campaign character                    | The server assigns the ID and owner. Members read the stored document. The owner or GM submits a draft with its expected revision.                                                                                                                                |
| Campaign rules                        | Persist the installed engine version and bundle digest when creating a campaign. A later deployment must preserve that choice.                                                                                                                                    |
| Command receipt and event             | Scope a unique request ID to campaign and actor. Record a digest of the inputs, the affected character revisions and the result in the same transaction as the changes. Replaying the same inputs returns the receipt. Reusing the ID for different inputs fails. |
| Cast and recipient effect             | Record one casting ID, its caster, spell and resolved choices. Give each recipient application an ID, source, expiry and stacking group. Ending concentration references the casting ID so independently applied effects survive.                                 |

The current API provides session and campaign discovery, creation, invitation, join, roster and character import. Under `/api/campaigns/{campaign}/characters/{character}`, GET downloads the canonical document. GET and POST on its `/edit` subpath open and save an owner/GM draft. A stale revision returns HTTP 409. Membership and edit rights are checked before disclosing character details.

### Delivery sequence after rules pinning

1. **Campaign actions.** `POST /api/campaigns/{campaign}/commands` accepts an action ID, request ID, actor, target references, revisions, and typed inputs as appropriate to each action. Bless commits the caster's slot, effect instances, timers, and a receipt in one transaction. The same runner handles recorded initiative, GM encounter updates, and DC20 resource actions. Repeating the same request returns its receipt, while a new request with stale revisions fails. The older Bless, initiative, and encounter request formats remain accepted.
2. **Delivery and recovery.** The authenticated sheet stream pushes its latest revision after a save or spell command commits. Reconnect starts with the current revision. The client fetches newer snapshots, ignores older responses, and preserves drafts. A future campaign event history will serve activity and Undo.
3. **Undo and expansion.** Record the changes attributable to each command. A compensating command must recheck authority and preserve intervening edits. Start with ending a cast, then add healing and saves. Require explicit adjudication where content lacks executable semantics.
4. **Public hosting gate.** Verify key rotation, session revocation, membership removal, GM transfer and a backup restored on a clean host. Keep the matching application build available with each backup. For multiple application instances, migrate SQLite rows, pins, command IDs and event ordering to PostgreSQL and repeat the conflict and retry tests.

### Rules ownership in code

Keep class focus permissions and familiar stat-block facts with versioned SRD content. Core rules expose those lookups alongside spell preparation, healing dice and modifiers, damage, conditions, concentration, currency, purchases, equipment, and attunement operations. Browser, CLI, and server callers can apply the same operations to a character document. UI components own input, layout, and feedback. For milestone 3, extend the existing cast proposal to cover every affected document in one command.
