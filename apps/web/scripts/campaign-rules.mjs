import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { authoringIrSchema, contentEntitySchema, packageManifestSchema } from "@dnd/content-schema";
import { characterDocumentSchema } from "@dnd/character-model";
import { packageManifest, rulesEngineOf } from "../src/lib/system-packages.mjs";
import { RequestError } from "./campaign-errors.mjs";
import {
  actionTimingSchema,
  targetedActionPresentation,
} from "../../../packages/system-workflows/targeted-actions.mjs";
import { characterDocumentShape } from "../../../packages/system-workflows/character-document.mjs";
import { delayedInitiativeSchema } from "../../../packages/system-workflows/delayed-initiative.mjs";
import { teamEncounterDefinitionSchema } from "../../../packages/system-workflows/encounter.mjs";
import { initiativeBenefitsSchema } from "../../../packages/system-workflows/initiative-benefits.mjs";
import { composeReleases } from "../../../packages/system-workflows/releases.mjs";
import { evaluateSheet, proposeSheetAction } from "../../../packages/system-workflows/sheet.mjs";
import { loadSystem } from "../../../packages/system-workflows/system.mjs";
import { readJson, repositoryRoot } from "./campaign-files.mjs";
import { loadSystemReleases, systemRelease } from "./system-releases.mjs";

export { repositoryRoot };

/** Reads the generated content of a package directory: its manifest, entities and rule records. */
export function loadPackageContent(directory) {
  const generated = resolve(directory, "generated");
  const ir = resolve(generated, "authoring-ir");
  return {
    manifest: packageManifestSchema.parse(readJson(resolve(generated, "manifest.json"))),
    entities: contentEntitySchema.array().parse(readJson(resolve(generated, "entities.json"))),
    authoringIr: readdirSync(ir)
      .filter((file) => file.endsWith(".json"))
      .sort()
      .map((file) => authoringIrSchema.parse(readJson(resolve(ir, file)))),
  };
}

export const pinColumns =
  "r.system_id AS systemId,r.edition,r.package_version AS packageVersion,r.engine_version AS engineVersion,r.bundle_digest AS bundleDigest";

/** Loads the newest release of a data-defined system with every earlier one in `previous`, newest
 * first. */
function loadDefinedSystem(releases, system) {
  const { systemId, directory } = system;
  const [newest, ...previous] = composeReleases(system.releases, (file) =>
    readJson(resolve(directory, file)),
  )
    .map(({ version, definition }) => ({
      ...loadSystem(system, definition),
      ...systemRelease(releases, systemId, version),
    }))
    .reverse();
  if (!newest) throw new Error(`${systemId} has no release.`);
  return { ...newest, previous };
}

/** A system whose package runs on the shared engine. Its `campaign` part declares the encounter
 * type and the rules that time effects and cast spells on other characters. A package that
 * declares its `document` stores characters in the shared shape; D&D keeps its own until every
 * system does. */
function loadEngineSystem(releases, system, manifest) {
  /** @type {{ encounter?: { type?: string }, initiativeBenefits?: unknown, delayedInitiative?: unknown, timing?: unknown, sheet?: { checks: string, updates: string, updateIds: string[] }, rolledActions?: unknown[], targetedRolls?: Record<string, string> }} */
  const campaign = manifest.campaign;
  const release = systemRelease(releases, system.systemId);
  return {
    ...release,
    rulesPackage: loadPackageContent(system.directory),
    schema: manifest.document
      ? characterDocumentShape({ ...release, ...manifest.document })
      : characterDocumentSchema,
    campaign,
    targetedPresentations: targetedActionPresentation.array().parse(manifest.targetedActions ?? []),
    // An encounter of alternating teams, with its initiative benefits and delayed turns.
    ...(campaign.encounter?.type === "alternating-teams" && {
      encounter: teamEncounterDefinitionSchema.parse(campaign.encounter),
    }),
    ...(campaign.initiativeBenefits !== undefined && {
      initiativeBenefits: initiativeBenefitsSchema.parse(campaign.initiativeBenefits),
    }),
    ...(campaign.delayedInitiative !== undefined && {
      delayedInitiative: delayedInitiativeSchema.parse(campaign.delayedInitiative),
    }),
    ...(campaign.timing !== undefined && { timing: actionTimingSchema.parse(campaign.timing) }),
  };
}

/** Reads a rule of a package on the shared engine for one character. */
export function readCharacterRule(rules, name, args, character) {
  const { rulesPackage } = rules;
  return rulesEngineOf(rulesPackage).read(name, args, { character, packages: [rulesPackage] });
}

/** Evaluates a character with the rules of a package on the shared engine. */
export function evaluateCharacter(rules, character) {
  const { rulesPackage } = rules;
  return rulesEngineOf(rulesPackage).evaluate({ character, packages: [rulesPackage] });
}

/** A list that the package's `campaign.sheet` names in an evaluation, such as its checks. */
function sheetList(rules, character, part) {
  const list = evaluateCharacter(rules, character)[rules.campaign.sheet[part]];
  if (!Array.isArray(list)) throw new Error(`The evaluation has no ${part}.`);
  return list;
}

/** A check of the character's sheet as a roll, or nothing when the sheet has no such check. */
export function proposeCheck(rules, character, id, advantage = 0) {
  if (!rules.rulesPackage)
    return proposeSheetAction(
      evaluateSheet(rules.sheetDefinition, rules.sheetInputs(character)),
      rules.sheetDefinition.actions[id],
      advantage,
    );
  const check = sheetList(rules, character, "checks").find((entry) => entry.id === id);
  if (!check || !Number.isInteger(advantage) || Math.abs(advantage) > 10) return undefined;
  return {
    type: "roll",
    request: {
      label: check.rollLabel ?? check.label,
      diceCount: 1 + Math.abs(advantage),
      diceSize: check.diceSize,
    },
    modifier: check.modifier,
    keep: advantage < 0 ? "lowest" : "highest",
    critical: check.critical,
  };
}

/** The state changes of an available update of the character's sheet, such as a rest. */
export function proposeUpdate(rules, character, id) {
  if (!rules.rulesPackage) {
    const definition = rules.sheetDefinition.actions[id];
    const proposal =
      definition &&
      proposeSheetAction(
        evaluateSheet(rules.sheetDefinition, rules.sheetInputs(character)),
        definition,
      );
    return proposal?.type === "update" ? proposal.changes : undefined;
  }
  const update = sheetList(rules, character, "updates").find((entry) => entry.id === id);
  return update?.available ? update.changes : undefined;
}

/** The IDs of the sheet updates that campaign commands carry out. */
export function sheetUpdateIds(rules) {
  if (!rules.rulesPackage)
    return Object.entries(rules.sheetDefinition?.actions ?? {})
      .filter(([, { type }]) => type === "update")
      .map(([id]) => id);
  return rules.campaign.sheet?.updateIds ?? [];
}

export function loadCampaignSystems(root = repositoryRoot) {
  const releases = loadSystemReleases(root);
  return Object.fromEntries(
    [...releases.values()].map((system) => {
      const manifest = packageManifest(system.systemId);
      // A package that still lists `files` plays campaigns on the former engine.
      return [
        system.systemId,
        manifest && !("files" in manifest)
          ? loadEngineSystem(releases, system, manifest)
          : loadDefinedSystem(releases, system),
      ];
    }),
  );
}

/** Whether a campaign's encounter orders participants by descending initiative. */
export function descendingInitiative(rules) {
  return rules?.campaign?.encounter?.type === "descending-initiative";
}

export function campaignPin(db, campaignId) {
  return db
    .prepare(`SELECT ${pinColumns} FROM campaign_rules r WHERE r.campaign_id=?`)
    .get(campaignId);
}

export function writeCampaignPin(db, id, rules) {
  db.prepare(
    `INSERT INTO campaign_rules (campaign_id,system_id,edition,package_version,engine_version,bundle_digest)
     VALUES (?,?,?,?,?,?)
     ON CONFLICT(campaign_id) DO UPDATE SET
       package_version=excluded.package_version,engine_version=excluded.engine_version,bundle_digest=excluded.bundle_digest
     WHERE campaign_rules.system_id=excluded.system_id AND campaign_rules.edition=excluded.edition`,
  ).run(
    id,
    rules.systemId,
    rules.edition,
    rules.packageVersion,
    rules.engineVersion,
    rules.bundleDigest,
  );
}

export function resolveCampaignPin(systems, pin) {
  if (!pin || !Object.hasOwn(systems, pin.systemId)) return undefined;
  return campaignRuleVersions(systems[pin.systemId]).find(
    (rules) =>
      rules.edition === pin.edition &&
      rules.packageVersion === pin.packageVersion &&
      rules.engineVersion === pin.engineVersion &&
      rules.bundleDigest === pin.bundleDigest,
  );
}

/** @template {{ bundleDigest: string }} T
 * @param {T & { previous?: readonly T[] }} rules @returns {T[]} */
export function campaignRuleVersions(rules) {
  return [rules, ...(rules.previous ?? [])];
}

export function documentSystem(input) {
  return input?.system ?? input?.ruleset?.system;
}

export function parseRulesCharacter(rules, input) {
  const edition = input?.edition ?? input?.ruleset?.edition;
  if (documentSystem(input) !== rules.systemId || edition !== rules.edition)
    throw new RequestError(409, `Choose a character for ${rules.label}.`);
  const parsed = rules.schema.safeParse(input);
  if (!parsed.success)
    throw new RequestError(
      400,
      rules.rulesPackage
        ? "Invalid character document."
        : parsed.error.issues.map(({ message }) => message).join(" "),
    );
  const character = parsed.data;
  let evaluation;
  if (rules.rulesPackage) {
    try {
      evaluation = rulesEngineOf(rules.rulesPackage).evaluate({
        character,
        packages: [rules.rulesPackage],
      });
    } catch {
      throw new RequestError(
        422,
        "The rules engine could not evaluate this character. Check its build and content references.",
      );
    }
    const errors = evaluation.validations.filter(({ severity }) => severity === "error");
    if (errors.length)
      throw new RequestError(422, errors.map(({ message }) => message.en).join(" "), errors);
  }
  return { character, evaluation };
}
