"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { z } from "zod";
import { campaignRequest, CampaignRequestUnconfirmed } from "../lib/campaign-api";
import { submitCampaignCommand, type CampaignCommand } from "../lib/campaign-command";
import {
  characterUrl,
  deleteBrowserCharacter,
  moveStoredCharacter,
  queueBrowserCharacter,
  useCharacterLibrary,
} from "../lib/character-library";
import { clearCharacterDraft, sameDocument } from "../lib/character-drafts";
import { loadStoredSheet, type StoredSheetSnapshot } from "../lib/campaign-sheet-updates";
import { publishCampaignRoll, sheetCampaignPath } from "../lib/campaign-dice";
import type { DiceExpressionResult } from "../lib/dice-expression";
import { availableInitiativeGrants } from "../../../../packages/system-workflows/initiative-benefits.mjs";
import {
  defaultDiceStyle,
  rollD20Fullscreen,
  rollDiceChoicesFullscreen,
  rollDiceFullscreen,
} from "../lib/fullscreen-dice";
import { chooseDicePoolResult, rollDicePoolChoices } from "../lib/dice-pool-choice";
import {
  applyD20MinimumPreference,
  dicePoolRollExpression,
  dicePoolRollDetail,
  rollD20,
  rollDice,
  type D20RollRequest,
  type DicePoolRollRequest,
  type DicePoolRollResult,
} from "../lib/dice-roll";
import type { SheetContent, SheetInspection, SheetRuntime } from "../lib/sheet-content";
import type { CreationSession } from "../lib/creation-session";
import type { FixtureOption, RulesPackages } from "../lib/server-data";
import { SheetRollResult } from "./sheet-roll-result";
import { SheetActions, SheetContent as SheetContentBlock } from "./sheet-content";
import { TargetedActionDialog } from "./targeted-action-dialog";
import type { TargetedAction } from "../lib/targeted-actions";
import { AccountAdmin } from "./account-admin";
import {
  CampaignCombatBanner,
  CampaignEncounter,
  useCampaignEncounter,
} from "./campaign-encounter";
import {
  browserCharacterUrl,
  characterRules,
  storedCharacterSchema,
  type StoredCharacter,
} from "../lib/stored-character";
import { bindSheet } from "../lib/sheet-packages";
import { characterOptionLabel, systemPresentation } from "../lib/system-presentation";
import { CharacterSwitch, type CharacterOption } from "./character-switch";
import { ActionIcon } from "./action-icon";
import { CampaignSaveControls } from "./campaign-save-controls";
import { CampaignPanel } from "./campaign-panel";
import { CampaignDicePanel } from "./campaign-dice-panel";
import { CreationDialog } from "./creation-dialog";
import { GeneratedSheet } from "./generated-sheet";
import { NewCharacter } from "./new-character";
import { TeamEncounter, TeamEncounterBanner, useTeamEncounter } from "./team-encounter";
import { WorkspaceHeader } from "./workspace-header";

const previousDocument = "dnd-character-manager.document.v1";
const lastBrowserKey = "dnd-character-manager.current-browser-character";
const emptyFixtures: readonly FixtureOption[] = [];

export function GeneratedCharacterSheet({
  rulesPackages,
  snapshot,
  fixtures = emptyFixtures,
}: {
  rulesPackages: RulesPackages;
  snapshot?: StoredSheetSnapshot;
  fixtures?: readonly FixtureOption[];
}) {
  const { ownerId, sessionKnown, account, accountAvailable, library, browser, message } =
    useCharacterLibrary(snapshot?.viewerId, snapshot?.path);
  const [character, setCharacter] = useState<StoredCharacter | undefined>(
    snapshot?.character ?? fixtures[0]?.character,
  );
  // The rules of the character's own system, or of the first installed one.
  const rulesPackage =
    (character && rulesPackages[characterRules(character).systemId]) ??
    Object.values(rulesPackages)[0];
  if (!rulesPackage) throw new Error("No rules package is installed.");
  const sheet = character
    ? bindSheet(character, rulesPackage, snapshot?.packageVersion)
    : undefined;
  const [fixture, setFixture] = useState(fixtures[0]?.filename ?? "");
  const [section, setSection] = useState<string>();
  const [showAdmin, setShowAdmin] = useState(false);
  const [values, setValues] = useState<Readonly<Record<string, string | number | boolean>>>({});
  const [form, setForm] = useState<CreationSession>();
  const [presented, setPresented] = useState<Readonly<Record<string, SheetContent>>>({});
  const [inspection, setInspection] = useState<SheetInspection>();
  const inspectionId = useId();
  const [action, setAction] = useState<{ data: TargetedAction; level: number; revision: number }>();
  const [undoDocument, setUndoDocument] = useState<{
    document: StoredCharacter;
    restoreControls?: (() => void) | undefined;
  }>();
  const [lastRoll, setLastRoll] = useState<SheetRuntime["previousRoll"] | DiceExpressionResult>();
  const [rolling, setRolling] = useState(false);
  const rollInFlight = useRef(false);
  const actorVersion = useRef(0);
  const [effects, setEffects] = useState(snapshot?.effects ?? []);
  const [key, setKey] = useState<string>();
  const [readyRevision, setReadyRevision] = useState<number>();
  const [committingAction, setCommittingAction] = useState(false);
  const [awaitedRevision, setAwaitedRevision] = useState<number>();
  const [moving, setMoving] = useState(false);
  const [showCampaigns, setShowCampaigns] = useState(false);
  const [diceStyle, setDiceStyle] = useState(defaultDiceStyle);
  const [creating, setCreating] = useState(false);
  const unconfirmedRoll = useRef<{ key: string; command: CampaignCommand }>(undefined);
  const [unconfirmedAction, setUnconfirmedAction] = useState<{
    key: string;
    command: CampaignCommand;
    action: Parameters<SheetRuntime["rollAction"]>[0];
  }>();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const importInput = useRef<HTMLInputElement>(null);
  const campaignPath = sheetCampaignPath(snapshot?.path);
  const campaignId = campaignPath?.split("/").at(-1) ?? null;
  const rollsPath = campaignPath && campaignPath + "/rolls";
  const encounterPath =
    campaignId && snapshot?.teamEncounter ? `/api/campaigns/${campaignId}/encounter` : undefined;
  const encounter = useTeamEncounter(encounterPath);
  const descendingPath =
    campaignPath && snapshot && !snapshot.teamEncounter ? campaignPath + "/encounter" : undefined;
  const descending = useCampaignEncounter(descendingPath);
  const activeEncounter =
    encounter.latest &&
    encounter.latest.teamEncounter.phase !== "idle" &&
    encounter.latest.teamEncounter.participants.some(({ id }) => id === character?.id)
      ? encounter.latest
      : undefined;
  const [benefitSelection, setBenefitSelection] = useState<{
    encounterId: string | null | undefined;
    ids: readonly string[];
  }>();
  const stateLocked = committingAction || awaitedRevision !== undefined || moving;
  const rollBenefits = character
    ? availableInitiativeGrants(
        activeEncounter?.initiativeBenefits,
        activeEncounter?.teamEncounter,
        activeEncounter?.initiativeBenefitUses,
        character.id,
      ).filter(({ effect }) => effect.type !== "incoming-advantage")
    : [];
  const benefitEncounter = activeEncounter?.teamEncounter.id;
  const hiddenActions = activeEncounter
    ? [
        activeEncounter.definition.initiative.action,
        activeEncounter.definition.resources.partyTurnEnd,
        ...(activeEncounter.teamEncounter.phase === "turns" &&
        activeEncounter.definition.resources.combatEnd
          ? [activeEncounter.definition.resources.combatEnd]
          : []),
      ]
    : [];
  // Later encounters grant the same benefit IDs, so a selection belongs to one encounter.
  const chosenBenefits = rollBenefits.filter(
    ({ id }) =>
      benefitSelection?.encounterId === benefitEncounter && benefitSelection?.ids.includes(id),
  );

  useEffect(() => {
    const hash = window.location.hash.slice(1);
    setShowCampaigns(hash === "campaigns");
    setShowAdmin(hash === "admin");
    if (hash && hash !== "admin" && hash !== "campaigns") setSection(hash);
  }, []);

  useEffect(() => {
    if (
      awaitedRevision !== undefined &&
      readyRevision !== undefined &&
      readyRevision >= awaitedRevision
    )
      setAwaitedRevision(undefined);
  }, [awaitedRevision, readyRevision]);

  useEffect(() => {
    if (snapshot) return;
    const requested = new URLSearchParams(window.location.search).get("browser");
    const recent = fixtures.length ? localStorage.getItem(lastBrowserKey) : null;
    if (requested || recent) {
      setKey(requested ?? recent ?? undefined);
      setCharacter(undefined);
      setFixture("");
      return;
    }
    if (!fixtures.length) return;
    const saved = localStorage.getItem(previousDocument);
    if (!saved) {
      if (fixtures[0])
        localStorage.setItem(previousDocument, JSON.stringify(fixtures[0].character));
      return;
    }
    try {
      const document = storedCharacterSchema.parse(JSON.parse(saved) as unknown);
      const example = fixtures.find(({ character }) => sameDocument(character, document));
      setCharacter(document);
      setFixture(example?.filename ?? "");
      if (!example) {
        const id = queueBrowserCharacter(document);
        setKey(id);
        localStorage.setItem(lastBrowserKey, id);
      }
      setError(`Restored ${document.name} from this browser.`);
    } catch {
      setError("This browser’s last character could not be restored.");
    }
  }, [snapshot, fixtures]);

  const browserEntry = browser.find((entry) => entry.key === key);
  useEffect(() => {
    if (!snapshot && !character && browserEntry) {
      setCharacter(browserEntry.character);
      setError(`Restored ${browserEntry.character.name} from this browser.`);
      if (fixtures.length)
        localStorage.setItem(previousDocument, JSON.stringify(browserEntry.character));
    }
  }, [snapshot, character, browserEntry, fixtures]);

  useEffect(() => {
    if (
      snapshot ||
      !character ||
      !browserEntry?.serverId ||
      browserEntry.pending ||
      !sameDocument(character, browserEntry.character)
    )
      return;
    const saved = library.find((entry) => entry.id === browserEntry.serverId);
    if (saved) window.location.replace(characterUrl(saved));
  }, [browserEntry, character, library, snapshot]);

  const applyServer = useCallback((document: StoredCharacter) => {
    actorVersion.current += 1;
    setCharacter(document);
    setUndoDocument(undefined);
  }, []);

  function store(document: StoredCharacter) {
    if (!snapshot) {
      const id = queueBrowserCharacter(document, ownerId, key);
      setKey(id);
      localStorage.setItem(lastBrowserKey, id);
      localStorage.setItem(previousDocument, JSON.stringify(document));
      setFixture("");
    }
    setCharacter(document);
  }

  function save(document: StoredCharacter, feedback?: string, restoreControls?: () => void) {
    actorVersion.current += 1;
    setUndoDocument(character && { document: character, restoreControls });
    store(document);
    if (feedback) setError(feedback);
  }

  function startDocument(document: StoredCharacter) {
    const id = queueBrowserCharacter(document, ownerId);
    if (
      snapshot ||
      !fixtures.length ||
      browserCharacterUrl(document, id).startsWith("/character-sheet?")
    ) {
      window.location.assign(browserCharacterUrl(document, id));
    } else {
      actorVersion.current += 1;
      setKey(id);
      localStorage.setItem(lastBrowserKey, id);
      localStorage.setItem(previousDocument, JSON.stringify(document));
      setCharacter(document);
      setFixture("");
      setSection(undefined);
      setShowCampaigns(false);
      setUndoDocument(undefined);
      setLastRoll(undefined);
      setValues({});
      setPresented({});
      setError(`${document.name} saved in this browser.`);
    }
  }

  function selectFixture(filename: string) {
    const example = fixtures.find((entry) => entry.filename === filename);
    if (!example) return;
    actorVersion.current += 1;
    localStorage.removeItem(lastBrowserKey);
    localStorage.setItem(previousDocument, JSON.stringify(example.character));
    setCharacter(example.character);
    setKey(undefined);
    setFixture(filename);
    setShowCampaigns(false);
    setValues({});
    setPresented({});
    setUndoDocument(undefined);
    setLastRoll(undefined);
    setError(`Loaded ${example.character.name}.`);
  }

  async function settleRoll<T>(operation: () => Promise<T>) {
    if (rollInFlight.current) throw new Error("Wait for the current dice to settle.");
    const version = actorVersion.current;
    setPoolChoice(undefined);
    rollInFlight.current = true;
    setRolling(true);
    try {
      const result = await operation();
      if (version !== actorVersion.current)
        throw new Error("The character changed during the roll.");
      return result;
    } finally {
      rollInFlight.current = false;
      setRolling(false);
    }
  }

  function shareRoll(result: NonNullable<SheetRuntime["previousRoll"]>, initiative = false) {
    const version = actorVersion.current;
    if (rollsPath && character)
      void publishCampaignRoll(rollsPath, result, character.id, initiative)
        .then(({ initiative: receipt }) => {
          if (version === actorVersion.current && receipt?.recorded === false)
            setError(`Initiative is already set to ${String(receipt.score)}.`);
        })
        .catch(() => {
          if (version === actorVersion.current)
            setError(`Rolled ${String(result.total)}. The campaign did not confirm receipt.`);
        });
  }

  async function runRoll<T extends NonNullable<SheetRuntime["previousRoll"]>>(
    operation: () => Promise<T>,
    initiative = false,
  ) {
    const result = await settleRoll(operation);
    setLastRoll(result);
    shareRoll(result, initiative);
    return result;
  }

  const [poolChoice, setPoolChoice] = useState<{
    name: string;
    version: number;
    candidates: DicePoolRollResult[];
    selected?: number;
  }>();
  const activePoolChoice = poolChoice?.version === actorVersion.current ? poolChoice : undefined;

  async function rollAlternativePools(name: string, request: DicePoolRollRequest, count: number) {
    const { candidates, fallback } = await settleRoll(() =>
      rollDiceChoicesFullscreen(request, count, undefined, diceStyle)
        .then((candidates) => ({ candidates, fallback: false }))
        .catch(() => ({ candidates: rollDicePoolChoices(request, count), fallback: true })),
    );
    setLastRoll(undefined);
    setPoolChoice({ name, candidates, version: actorVersion.current });
    candidates.forEach((result, index) => {
      shareRoll({
        ...result,
        label: `${result.label} · pool ${String(index + 1)} of ${String(count)}`,
      });
    });
    setError(
      `${fallback ? "3D dice were unavailable. The sheet used the fallback roller for all complete pools. " : ""}${name}: choose one complete damage pool.`,
    );
  }

  function rollCheck(request: D20RollRequest, initiative = false) {
    const dice = applyD20MinimumPreference(request, values.minimums !== false);
    return runRoll(
      () => rollD20Fullscreen(dice, undefined, diceStyle).catch(() => rollD20(dice)),
      initiative,
    );
  }

  function rollPool(request: DicePoolRollRequest) {
    return runRoll(() =>
      rollDiceFullscreen(request, undefined, diceStyle).catch(() => rollDice(request)),
    );
  }

  const runtime: SheetRuntime = {
    values,
    value: (id) => values[id],
    change: (id, value) => {
      setValues((current) => ({ ...current, [id]: value }));
    },
    save,
    undo: () => {
      if (!undoDocument) return;
      actorVersion.current += 1;
      store(undoDocument.document);
      undoDocument.restoreControls?.();
      setUndoDocument(undefined);
      setLastRoll(undefined);
      setPresented({});
      setError("Undid the last character change.");
    },
    canUndo: undoDocument !== undefined,
    message: setError,
    showRoll: setLastRoll,
    present: (id, block) => {
      setPresented((current) =>
        block
          ? { ...current, [id]: block }
          : Object.fromEntries(Object.entries(current).filter(([entry]) => entry !== id)),
      );
    },
    rollCheck,
    rollPool,
    rollAction,
    applyUpdate: applyAction,
    rollAlternativePools,
    previousRoll: lastRoll && "kind" in lastRoll ? lastRoll : undefined,
    externalEffects: effects.map(({ statusId }) => statusId),
    inspect: setInspection,
    openForm: setForm,
    rollBenefits:
      benefitEncounter && chosenBenefits.length
        ? { encounterId: benefitEncounter, grants: chosenBenefits }
        : undefined,
    targetedActions: snapshot?.targetedActions ?? [],
    hiddenActions,
    availableBenefits: rollBenefits.map(({ id, label }) => ({ id, label })),
    chooseBenefits: (ids) => {
      setBenefitSelection({ encounterId: benefitEncounter, ids });
    },
    rollWithBenefits: (check, advantage) =>
      confirmCheck({ check, advantage, grants: chosenBenefits.map(({ id }) => id) }),
    openTargetedAction: (data, level) => {
      if (stateLocked || readyRevision === undefined) setError(data.waitForSync);
      else setAction({ data, level, revision: readyRevision });
    },
  };
  const projected = sheet?.content?.(runtime, section);
  const targetedCommands = runtime.targetedActions
    .filter(({ placement }) => placement === "panel")
    .map((data) => ({
      id: data.action,
      label: data.title,
      run: () => {
        runtime.openTargetedAction(data, 1);
      },
    }));
  const targetedContent: SheetContent | undefined = targetedCommands.length
    ? { type: "commands", commands: targetedCommands }
    : undefined;

  async function importCharacter(file?: File) {
    if (!file) return;
    try {
      const document = storedCharacterSchema.parse(JSON.parse(await file.text()) as unknown);
      startDocument(document);
      setError(`Imported ${document.name}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not import the character.");
    } finally {
      if (importInput.current) importInput.current.value = "";
    }
  }

  async function applyAction(id: string, changes: Record<string, number>) {
    if (!character || !sheet) return;
    if (!campaignId || !snapshot || !navigator.onLine) {
      save(sheet.updateResources(changes));
      return;
    }
    if (stateLocked || readyRevision === undefined)
      throw new Error("Wait for the sheet to finish syncing before using this action.");
    setCommittingAction(true);
    try {
      const receipt = z.object({ revision: z.number().int().positive() }).parse(
        await submitCampaignCommand("/api/campaigns/" + campaignId, {
          actionId: "sheet." + id,
          requestId: window.crypto.randomUUID(),
          expectedViewer: snapshot.viewerId,
          actor: { id: character.id, revision: readyRevision },
        }),
      );
      setAwaitedRevision(receipt.revision);
    } finally {
      setCommittingAction(false);
    }
  }

  async function rollAction(action: Parameters<SheetRuntime["rollAction"]>[0]) {
    if (!character || !sheet || stateLocked || rollInFlight.current)
      throw new Error("Wait for the current sheet action to finish.");
    if (!campaignPath) {
      const result = await settleRoll(async () => {
        const dice = await rollDiceFullscreen(action.request, undefined, diceStyle).catch(() =>
          rollDice(action.request),
        );
        return action.resolve(dice.dice);
      });
      save(sheet.updateResources(action.changes), result.detail);
      setLastRoll(result);
      return;
    }
    if (!snapshot || readyRevision === undefined || !navigator.onLine)
      throw new Error("Wait for the campaign sheet to reconnect and sync.");
    const key = JSON.stringify([
      campaignPath,
      snapshot.viewerId,
      character.id,
      action.id,
      action.inputs,
    ]);
    const pending = unconfirmedAction;
    if (pending && pending.key !== key)
      throw new Error("Confirm the previous action with the same choices before rolling again.");
    const command = pending?.command ?? {
      actionId: action.id,
      requestId: crypto.randomUUID(),
      expectedViewer: snapshot.viewerId,
      actor: { id: character.id, revision: readyRevision },
      inputs: action.inputs,
    };
    setCommittingAction(true);
    try {
      const { revision, roll } = z
        .object({
          revision: z.number().int().positive(),
          roll: z.object({
            label: z.string(),
            expression: z.string(),
            detail: z.string(),
            total: z.number(),
          }),
        })
        .parse(await submitCampaignCommand(campaignPath, command));
      setUnconfirmedAction(undefined);
      setAwaitedRevision(revision);
      if (action.inputs.benefits) setBenefitSelection(undefined);
      setLastRoll(roll);
      setError(roll.detail);
    } catch (cause) {
      setUnconfirmedAction(
        cause instanceof CampaignRequestUnconfirmed ? { key, command, action } : undefined,
      );
      throw cause;
    } finally {
      setCommittingAction(false);
    }
  }

  const [unconfirmedCheck, setUnconfirmedCheck] = useState<{
    check: string;
    advantage: number;
    grants: string[];
  }>();

  /** Rolls a check with encounter benefits, and keeps it for a retry if the reply is lost. */
  async function confirmCheck(roll: { check: string; advantage: number; grants: string[] }) {
    try {
      const result = await settleRoll(() =>
        rollWithBenefits(roll.check, roll.advantage, roll.grants),
      );
      setUnconfirmedCheck(undefined);
      setBenefitSelection({ encounterId: benefitEncounter, ids: [] });
      setLastRoll(result);
    } catch (cause) {
      if (!(cause instanceof CampaignRequestUnconfirmed)) {
        setUnconfirmedCheck(undefined);
        throw cause;
      }
      setUnconfirmedCheck(roll);
      setError("The campaign did not confirm this roll. Retry confirmation to recover the result.");
    }
  }

  async function rollWithBenefits(id: string, advantage: number, grants: string[]) {
    if (!snapshot || !campaignPath || !character)
      throw new Error("Open a campaign sheet to use an initiative benefit.");
    const check = { check: id, advantage, grants: [...grants].sort() };
    const key = JSON.stringify([campaignPath, snapshot.viewerId, character.id, check]);
    let command =
      unconfirmedRoll.current?.key === key ? unconfirmedRoll.current.command : undefined;
    if (!command) {
      if (!navigator.onLine)
        throw new Error("Reconnect to the campaign to use an initiative benefit.");
      const encounterId = activeEncounter?.teamEncounter.id;
      if (!encounterId || readyRevision === undefined)
        throw new Error(
          "Wait for the campaign sheet to finish syncing before using an initiative benefit.",
        );
      command = {
        actionId: "team.roll-with-benefits",
        requestId: window.crypto.randomUUID(),
        expectedViewer: snapshot.viewerId,
        actor: { id: character.id, revision: readyRevision },
        inputs: { ...check, encounterId },
      };
    }
    try {
      const { roll } = z
        .object({
          roll: z.object({
            label: z.string(),
            total: z.number(),
            expression: z.string(),
            detail: z.string(),
          }),
        })
        .parse(await submitCampaignCommand(campaignPath, command));
      unconfirmedRoll.current = undefined;
      return roll;
    } catch (cause) {
      unconfirmedRoll.current =
        cause instanceof CampaignRequestUnconfirmed ? { key, command } : undefined;
      throw cause;
    }
  }

  async function move(target: string | null) {
    if (!snapshot || !character || readyRevision === undefined || stateLocked)
      throw new Error("Wait for the open character to finish syncing before moving it.");
    setMoving(true);
    try {
      await moveStoredCharacter(snapshot, character.id, target, readyRevision);
    } catch (cause) {
      setMoving(false);
      throw cause;
    }
  }

  async function remove() {
    if (!character || !window.confirm(`Delete ${character.name}?`)) return;
    setDeleting(true);
    try {
      if (snapshot) {
        const latest = await loadStoredSheet(snapshot.path, snapshot.bundleDigest);
        if (latest.viewerId !== snapshot.viewerId)
          throw new Error("Sign in again to delete this character.");
        await campaignRequest(snapshot.path.replace(/\/edit$/, "/delete"), {
          expectedRevision: latest.revision,
          expectedViewer: snapshot.viewerId,
          confirm: latest.character.name,
        });
        clearCharacterDraft(snapshot);
      } else if (key) {
        deleteBrowserCharacter(key);
        if (localStorage.getItem(lastBrowserKey) === key) {
          localStorage.removeItem(lastBrowserKey);
          localStorage.removeItem(previousDocument);
        }
      }
      window.location.replace("/");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete the character.");
      setDeleting(false);
    }
  }

  const selected = character
    ? snapshot
      ? characterUrl({ id: character.id, campaignId })
      : browserCharacterUrl(character, key ?? "")
    : "";
  const switchOptions: CharacterOption[] = [
    { value: "", label: "Choose a saved character", disabled: true },
    { value: "/", label: "Sample and browser sheets" },
    ...(character && snapshot && !library.some((entry) => entry.id === character.id)
      ? [
          {
            value: selected,
            label: characterOptionLabel(character.name, characterRules(character).systemId, null),
          },
        ]
      : []),
    ...library.map((entry) => ({
      value: characterUrl(entry),
      label: characterOptionLabel(entry.name, entry.system, entry.campaignName),
    })),
    ...browser
      .filter((entry) => entry.pending || entry.key === key)
      .map((entry) => ({
        value: browserCharacterUrl(entry.character, entry.key),
        label: characterOptionLabel(
          entry.character.name,
          characterRules(entry.character).systemId,
          null,
          true,
        ),
      })),
  ];
  return (
    <main>
      <WorkspaceHeader
        rulesLabel={
          character ? systemPresentation(characterRules(character).systemId).label : undefined
        }
        storage={campaignId ? "Campaign storage" : snapshot ? "Server storage" : "Browser storage"}
        account={account}
        accountAvailable={accountAvailable}
        onNavigate={(page) => {
          setShowAdmin(page === "admin");
          setShowCampaigns(page === "campaigns");
          if (page === "settings" && sheet?.views.some(({ id }) => id === "settings"))
            setSection("settings");
          else if (page === "settings" && sheet?.edit) setForm(sheet.edit());
        }}
      >
        <div className="header-actions">
          {(snapshot !== undefined || ownerId !== undefined || browser.length > 0) && (
            <CharacterSwitch
              selected={selected}
              options={switchOptions}
              select={(target) => {
                const document = browser.find(
                  (entry) => browserCharacterUrl(entry.character, entry.key) === target,
                );
                if (document && fixtures.length && !snapshot) {
                  actorVersion.current += 1;
                  localStorage.setItem(lastBrowserKey, document.key);
                  localStorage.setItem(previousDocument, JSON.stringify(document.character));
                  setKey(document.key);
                  setCharacter(document.character);
                  setUndoDocument(undefined);
                  setLastRoll(undefined);
                  setValues({});
                  setPresented({});
                  setFixture("");
                  setSection(undefined);
                  setError(`Restored ${document.character.name} from this browser.`);
                } else if (target) window.location.assign(target);
              }}
            />
          )}
          {fixtures.length > 0 && !snapshot && (
            <label className="select-wrap">
              <span className="sr-only">Select sample character</span>
              <select
                value={fixture}
                onChange={(event) => {
                  selectFixture(event.target.value);
                }}
              >
                {!fixture && (
                  <option value="" disabled>
                    Choose a sample
                  </option>
                )}
                {fixtures.map(({ filename, label }) => (
                  <option key={filename} value={filename}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {snapshot && character && (
            <CampaignSaveControls
              initial={snapshot}
              character={character}
              onEffectsChanged={setEffects}
              onSheetChanged={applyServer}
              onReadyRevisionChange={setReadyRevision}
              paused={deleting || moving}
            />
          )}
          <button
            type="button"
            className="button secondary icon-button"
            aria-label="New character"
            title="New character"
            onClick={() => {
              setCreating(true);
            }}
          >
            <ActionIcon name="new-character" />
          </button>
          <input
            type="file"
            className="sr-only"
            ref={importInput}
            aria-label="Import a character JSON file"
            accept=".json,application/json"
            onChange={(event) => {
              void importCharacter(event.target.files?.[0]);
            }}
          />
          <button
            type="button"
            className="button secondary icon-button"
            aria-label="Import JSON"
            title="Import JSON"
            onClick={() => {
              importInput.current?.click();
            }}
          >
            <ActionIcon name="upload" />
          </button>
          {sheet?.quickActions && <SheetActions commands={sheet.quickActions(runtime)} />}
          {character && (
            <>
              <button
                type="button"
                className="button secondary icon-button"
                aria-label="Rename character"
                onClick={() => {
                  const name = window.prompt("Character name", character.name)?.trim();
                  if (name && name.length <= 80 && name !== character.name)
                    save({ ...character, name }, `Renamed to ${name}.`);
                }}
              >
                <ActionIcon name="edit" />
              </button>
              {sheet?.edit && (
                <button
                  type="button"
                  className="button secondary icon-button"
                  aria-label="Edit character"
                  title="Edit character"
                  onClick={() => {
                    if (sheet.edit) setForm(sheet.edit());
                  }}
                >
                  <ActionIcon name="edit" />
                </button>
              )}
              <button
                type="button"
                className="button danger icon-button"
                aria-label="Delete character"
                title="Delete character"
                disabled={
                  deleting || stateLocked || (snapshot !== undefined && readyRevision === undefined)
                }
                onClick={() => void remove()}
              >
                <ActionIcon name="delete" />
              </button>
              <button
                type="button"
                className="button primary icon-button"
                aria-label="Export"
                title="Export JSON"
                onClick={() => {
                  const url = URL.createObjectURL(
                    new Blob([JSON.stringify(character, null, 2)], { type: "application/json" }),
                  );
                  const link = document.createElement("a");
                  link.href = url;
                  link.download = character.name + ".json";
                  link.click();
                  URL.revokeObjectURL(url);
                }}
              >
                <ActionIcon name="download" />
              </button>
            </>
          )}
        </div>
      </WorkspaceHeader>
      <div id="top" className="workspace">
        {error ? (
          <p className="notice" role="status">
            {error}
          </p>
        ) : message ? (
          <p className="notice" role="status">
            {message}
          </p>
        ) : null}
        {unconfirmedAction && unconfirmedAction.command.actor?.id === character?.id && (
          <button
            type="button"
            className="button secondary"
            disabled={stateLocked}
            onClick={() => {
              void rollAction(unconfirmedAction.action).catch((cause: unknown) => {
                setError(
                  cause instanceof Error ? cause.message : "Could not confirm the action roll.",
                );
              });
            }}
          >
            Retry action confirmation
          </button>
        )}
        {unconfirmedCheck && (
          <button
            type="button"
            className="button secondary"
            disabled={rolling}
            onClick={() => {
              void confirmCheck(unconfirmedCheck).catch((cause: unknown) => {
                setError(cause instanceof Error ? cause.message : "Could not confirm the roll.");
              });
            }}
          >
            Retry roll confirmation
          </button>
        )}
        {rolling && (
          <div className="dice-rolling-guard" role="status" aria-busy="true">
            Rolling dice…
          </div>
        )}
        <TeamEncounterBanner snapshot={encounter.latest} characterId={character?.id} />
        {character && descendingPath && (
          <CampaignCombatBanner
            encounter={descending.latest}
            characterId={character.id}
            onRoll={
              sheet?.initiative
                ? () => {
                    const request = sheet.initiative?.();
                    if (request)
                      void rollCheck(request, true).catch((cause: unknown) => {
                        setError(
                          cause instanceof Error ? cause.message : "Could not roll initiative.",
                        );
                      });
                  }
                : undefined
            }
            rollDisabled={rolling}
            onView={() => {
              setShowCampaigns(false);
              setSection("combat");
            }}
          />
        )}
        {effects.map(({ castId, statusId, casterName }) => (
          <p key={castId} className="notice">
            {rulesPackage.entities.find(({ id }) => id === statusId)?.name.en ?? statusId} from{" "}
            {casterName}
          </p>
        ))}
        {lastRoll && (
          <SheetRollResult
            result={lastRoll}
            color={diceStyle.color}
            dismiss={() => {
              setLastRoll(undefined);
            }}
          />
        )}
        {activePoolChoice && (
          <SheetContentBlock
            block={{
              type: "cards",
              cards: [
                {
                  id: "pools",
                  title: `${activePoolChoice.name}: choose one complete damage pool`,
                  groupLabel: `${activePoolChoice.name} damage choice`,
                  commands: [
                    ...activePoolChoice.candidates.map((candidate, index) => ({
                      id: String(index),
                      label: `Use pool ${String(index + 1)}: ${dicePoolRollExpression(candidate)} · ${dicePoolRollDetail(candidate)}`,
                      pressed: activePoolChoice.selected === index,
                      run: () => {
                        const result = chooseDicePoolResult(activePoolChoice.candidates, index);
                        if (activePoolChoice.selected !== index) shareRoll(result);
                        setLastRoll(result);
                        setPoolChoice({ ...activePoolChoice, selected: index });
                      },
                    })),
                    {
                      id: "dismiss",
                      label: "Dismiss damage choice",
                      run: () => {
                        setPoolChoice(undefined);
                        setLastRoll(undefined);
                      },
                    },
                  ],
                },
              ],
            }}
          />
        )}
        {showAdmin && account?.admin ? <AccountAdmin userId={account.id} /> : null}
        {character && (rollsPath !== undefined || !showCampaigns) && (
          <CampaignDicePanel
            key={rollsPath ?? "local-dice"}
            path={rollsPath}
            characterId={character.id}
            syncStyle={ownerId !== undefined}
            onStyleChanged={setDiceStyle}
          />
        )}
        {character && sheet && !showAdmin ? (
          <>
            <GeneratedSheet
              key={character.id}
              name={character.name}
              definition={sheet.definition}
              views={
                ownerId
                  ? [...sheet.views, { id: "campaigns", label: "Campaigns", panels: [] }]
                  : sheet.views
              }
              selectedSection={showCampaigns ? "campaigns" : section}
              onSectionChange={(id) => {
                setShowCampaigns(id === "campaigns");
                if (id !== "campaigns") setSection(id);
              }}
              inputs={projected?.inputs ?? sheet.inputs}
              content={{
                ...projected?.blocks,
                ...presented,
                ...(targetedContent ? { "targeted-actions": targetedContent } : {}),
              }}
              summaryContent={projected?.summary}
              diceStyle={diceStyle}
              onAction={campaignId ? applyAction : undefined}
              stateLocked={stateLocked || rolling}
              rollBenefits={sheet.content ? [] : rollBenefits}
              selectedBenefits={chosenBenefits.map(({ id }) => id)}
              onBenefitsChange={(ids) => {
                setBenefitSelection({ encounterId: benefitEncounter, ids });
              }}
              onBenefitRoll={rollWithBenefits}
              hiddenActions={hiddenActions}
              onRoll={
                rollsPath
                  ? (result) => publishCampaignRoll(rollsPath, result, character.id)
                  : undefined
              }
              onDisplayRoll={setLastRoll}
              onChange={(changes) => {
                save(sheet.updateResources(changes));
              }}
            />
            {showCampaigns && (
              <CampaignPanel
                key={ownerId}
                character={character}
                rulesPackages={rulesPackages}
                openSheet={
                  snapshot && {
                    campaignId,
                    canMove: readyRevision !== undefined && !stateLocked,
                    move,
                  }
                }
              />
            )}
          </>
        ) : !showAdmin ? (
          <p role="status">
            {sessionKnown
              ? "Choose a saved character or create a new one."
              : "Opening character sheet…"}
          </p>
        ) : null}
        {descendingPath && section === "combat" && !showCampaigns && (
          <CampaignEncounter path={descendingPath} tracker={descending} />
        )}
        {character && encounterPath && (
          <TeamEncounter
            path={encounterPath}
            tracker={encounter}
            actor={{ id: character.id, revision: readyRevision }}
          />
        )}
      </div>
      {creating && (
        <NewCharacter
          rulesPackages={rulesPackages}
          onCancel={() => {
            setCreating(false);
          }}
          onComplete={(document) => {
            setCreating(false);
            startDocument(document);
          }}
        />
      )}
      {form && (
        <CreationDialog
          initial={form}
          onCancel={() => {
            setForm(undefined);
          }}
          onComplete={(document) => {
            save(document, "Character changes applied.");
            setForm(undefined);
          }}
        />
      )}
      {inspection && (
        <div className="drawer-backdrop">
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby={inspectionId}
            className="trace-drawer"
          >
            <header className="drawer-heading">
              <h2 id={inspectionId}>Calculation trace</h2>
              <button
                type="button"
                className="button secondary"
                aria-label="Close calculation trace"
                onClick={() => {
                  setInspection(undefined);
                }}
              >
                ×
              </button>
            </header>
            <strong>{inspection.title}</strong>
            {inspection.entries.map((entry, index) => (
              <p key={index}>
                {entry.label} · {entry.value}
              </p>
            ))}
          </aside>
        </div>
      )}
      {action && campaignPath && character && (
        <TargetedActionDialog
          data={action.data}
          path={campaignPath}
          actorId={character.id}
          actorName={character.name}
          viewerId={snapshot?.viewerId}
          expectedRevision={action.revision}
          preferredValue={action.level}
          onClose={() => {
            setAction(undefined);
          }}
          onCommitted={(message) => {
            setAction(undefined);
            setError(message);
          }}
        />
      )}
    </main>
  );
}
