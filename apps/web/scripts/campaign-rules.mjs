import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { z } from "zod";
import { authoringIrSchema, contentEntitySchema, packageManifestSchema } from "@dnd/content-schema";
import { characterDocumentSchema } from "@dnd/character-model";
import { evaluateCharacter } from "@dnd/rules-core";
import {
  dc20CharacterSchema,
  dc20CreationPackage,
  dc20RulesId,
  dc20SheetDefinition,
  dc20SheetInputs,
} from "../src/lib/dc20.mjs";
import { currentDc20CharacterSchema, dc20SpellRules } from "../src/lib/dc20-build.mjs";
import {
  dc20EquipmentRules,
  equippedDc20CharacterSchema,
  equippedDc20SheetDefinition,
  equippedDc20SheetInputs,
} from "../src/lib/dc20-equipment.mjs";
import {
  dc20OrderedSheetDefinition,
  dc20OrderedSheetInputs,
  dc20OrderVersion,
  orderedDc20CharacterSchema,
} from "../src/lib/dc20-order.mjs";
import { RequestError } from "./campaign-errors.mjs";
import { teamEncounterDefinitionSchema } from "../../../packages/system-workflows/encounter.mjs";
import { initiativeBenefitsSchema } from "../../../packages/system-workflows/initiative-benefits.mjs";
import { delayedInitiativeSchema } from "../../../packages/system-workflows/delayed-initiative.mjs";
import {
  loadSheetTargetedActions,
  targetedActionPresentation,
} from "../../../packages/system-workflows/targeted-actions.mjs";

export const repositoryRoot = basename(process.cwd()) === "web" ? resolve("../..") : process.cwd();
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const sourceDigest = z.string().regex(/^[a-f0-9]{64}$/);
const targetedReleaseSchema = z
  .object({
    file: z.string().regex(/^[\w-]+\.json$/),
    workflowDigest: sourceDigest.optional(),
    runnerDigest: sourceDigest.optional(),
  })
  .strict();

export function loadSrdPackage(root = repositoryRoot) {
  const generated = resolve(root, "packages/content-srd-5.2.1/generated");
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

export function loadCampaignRules(root = repositoryRoot) {
  const rulesPackage = loadSrdPackage(root);
  const { version: engineVersion } = readJson(resolve(root, "packages/rules-core/package.json"));
  // Hash the inputs used by this build. Fixed field order and file names make the digest
  // independent of checkout location and directory iteration order.
  const files = [
    "packages/rules-core/dist/index.js",
    "packages/character-model/dist/index.js",
    "packages/calculation-trace/dist/index.js",
    "packages/content-schema/dist/index.js",
    "packages/content-srd-5.2.1/familiar-stat-blocks.json",
  ];
  const artifacts = files.map((file) => [
    file,
    createHash("sha256")
      .update(readFileSync(resolve(root, file)))
      .digest("hex"),
  ]);
  const schemaLibraryVersion = readJson(
    resolve(root, "packages/content-schema/node_modules/zod/package.json"),
  ).version;
  const bundleDigest = createHash("sha256")
    .update(JSON.stringify([engineVersion, schemaLibraryVersion, rulesPackage, artifacts]))
    .digest("hex");
  return { rulesPackage, engineVersion: String(engineVersion), bundleDigest };
}

export const legacySystem = "dnd5e";
export const pinColumns =
  "r.system_id AS systemId,r.edition,r.package_version AS packageVersion,r.engine_version AS engineVersion,r.bundle_digest AS bundleDigest";

export function loadCampaignSystems(root = repositoryRoot) {
  const dnd = loadCampaignRules(root);
  const dc20 = dc20CreationPackage.manifest;
  const hash = createHash("sha256");
  hash.update(JSON.stringify([dc20.systemId, dc20.edition, dc20.version, dc20RulesId]));
  for (const file of [
    "packages/content-dc20-0.10/creation.json",
    "packages/content-dc20-0.10/sheet.json",
    "packages/content-dc20-0.10/class-profiles.json",
    "packages/system-workflows/creation.mjs",
    "packages/system-workflows/sheet.mjs",
    "apps/web/src/lib/dc20.mjs",
    "node_modules/zod/package.json",
  ]) {
    const contentDigest = createHash("sha256")
      .update(readFileSync(resolve(root, file)))
      .digest("hex");
    hash.update(JSON.stringify([file, contentDigest]));
  }
  const originalDc20 = {
    systemId: dc20.systemId,
    edition: dc20.edition,
    label: dc20.label,
    packageVersion: dc20.version,
    engineVersion: dc20RulesId,
    bundleDigest: hash.digest("hex"),
    schema: dc20CharacterSchema,
    sheetDefinition: dc20SheetDefinition,
    sheetInputs: dc20SheetInputs,
    legacyCombat: false,
  };
  const encounterFile = "packages/content-dc20-0.10/encounter.json";
  const encounter = teamEncounterDefinitionSchema.parse(readJson(resolve(root, encounterFile)));
  if (
    dc20SheetDefinition.actions[encounter.initiative.action]?.type !== "roll" ||
    Object.values(encounter.resources).some(
      (id) => dc20SheetDefinition.actions[id]?.type !== "update",
    )
  )
    throw new Error("The encounter references missing sheet actions.");
  const encounterHash = createHash("sha256").update(originalDc20.bundleDigest);
  for (const file of [encounterFile, "packages/system-workflows/encounter.mjs"]) {
    const digest = createHash("sha256")
      .update(readFileSync(resolve(root, file)))
      .digest("hex");
    encounterHash.update(JSON.stringify([file, digest]));
  }
  const teamDc20 = {
    ...originalDc20,
    packageVersion: encounter.packageVersion,
    bundleDigest: encounterHash.digest("hex"),
    encounter,
  };
  const benefitsFile = "packages/content-dc20-0.10/initiative-benefits.json";
  const initiativeBenefits = initiativeBenefitsSchema.parse(readJson(resolve(root, benefitsFile)));
  const benefitsHash = createHash("sha256").update(teamDc20.bundleDigest);
  for (const file of [benefitsFile, "packages/system-workflows/initiative-benefits.mjs"]) {
    const digest = createHash("sha256")
      .update(readFileSync(resolve(root, file)))
      .digest("hex");
    benefitsHash.update(JSON.stringify([file, digest]));
  }
  const benefitsDc20 = {
    ...teamDc20,
    packageVersion: initiativeBenefits.packageVersion,
    bundleDigest: benefitsHash.digest("hex"),
    initiativeBenefits,
  };
  const delayFile = "packages/content-dc20-0.10/delayed-initiative.json";
  const delayedInitiative = delayedInitiativeSchema.parse(readJson(resolve(root, delayFile)));
  const delayHash = createHash("sha256").update(benefitsDc20.bundleDigest);
  for (const file of [delayFile, "packages/system-workflows/delayed-initiative.mjs"]) {
    const digest = createHash("sha256")
      .update(readFileSync(resolve(root, file)))
      .digest("hex");
    delayHash.update(JSON.stringify([file, digest]));
  }
  const delayedDc20 = {
    ...benefitsDc20,
    packageVersion: delayedInitiative.packageVersion,
    bundleDigest: delayHash.digest("hex"),
    delayedInitiative,
  };
  const targetedDirectory = "packages/content-dc20-0.10";
  const releases = targetedReleaseSchema
    .array()
    .parse(readJson(resolve(root, targetedDirectory, "targeted-action-releases.json")));
  const previous = [benefitsDc20, teamDc20, originalDc20];
  let dc20Rules = {
    ...delayedDc20,
    /** @type {ReturnType<typeof loadSheetTargetedActions>["actions"]} */
    sheetTargetedActions: [],
  };
  for (const release of releases) {
    const file = `${targetedDirectory}/${release.file}`;
    const targeted = loadSheetTargetedActions(readJson(resolve(root, file)), dc20SheetDefinition);
    const digest = createHash("sha256").update(dc20Rules.bundleDigest);
    // Package 5 keeps its original interpreter fingerprints. The current interpreter
    // accepts more declarations and evaluates the older Heal declaration the same way.
    const sources = [
      [file, undefined],
      ["packages/system-workflows/targeted-actions.mjs", release.workflowDigest],
      ["apps/web/scripts/campaign-targeted-actions.mjs", release.runnerDigest],
    ];
    for (const [source, historicalDigest] of sources) {
      const fingerprint =
        historicalDigest ??
        createHash("sha256")
          .update(readFileSync(resolve(root, source)))
          .digest("hex");
      digest.update(JSON.stringify([source, fingerprint]));
    }
    previous.unshift(dc20Rules);
    dc20Rules = {
      ...dc20Rules,
      packageVersion: targeted.packageVersion,
      bundleDigest: digest.digest("hex"),
      sheetTargetedActions: [...dc20Rules.sheetTargetedActions, ...targeted.actions],
    };
  }
  const loadoutActions = dc20Rules.sheetTargetedActions.map((action) => {
    const id = action.presentation.entity;
    const { confirmation } = dc20SpellRules.targeting[id];
    return {
      ...action,
      presentation: {
        ...action.presentation,
        placement: "entity",
        confirmation: { ...action.presentation.confirmation, label: confirmation },
      },
      eligibility: { path: "build.spells", includes: id },
    };
  });
  const loadouts = loadSheetTargetedActions(
    { packageVersion: dc20SpellRules.packageVersion, actions: loadoutActions },
    dc20SheetDefinition,
  );
  const loadoutHash = createHash("sha256").update(dc20Rules.bundleDigest);
  for (const file of [
    `${targetedDirectory}/spell-loadouts.json`,
    "apps/web/src/lib/dc20-build.mjs",
    "packages/system-workflows/targeted-actions.mjs",
    "apps/web/scripts/campaign-targeted-actions.mjs",
  ]) {
    const digest = createHash("sha256")
      .update(readFileSync(resolve(root, file)))
      .digest("hex");
    loadoutHash.update(JSON.stringify([file, digest]));
  }
  previous.unshift(dc20Rules);
  const spellLoadoutRules = {
    ...dc20Rules,
    packageVersion: loadouts.packageVersion,
    bundleDigest: loadoutHash.digest("hex"),
    schema: currentDc20CharacterSchema,
    sheetTargetedActions: loadouts.actions,
    sheetFeatures: ["spell-loadouts"],
  };
  const equipmentHash = createHash("sha256").update(spellLoadoutRules.bundleDigest);
  for (const [file, historicalDigest] of [
    [`${targetedDirectory}/starting-equipment.json`, undefined],
    // The equipment evaluator now accepts an optional catalog. Its default
    // catalog and scoring are preserved for package 8.
    [
      "apps/web/src/lib/dc20-equipment.mjs",
      "af92ec36b3c651a94da0dde79070dc2e9db66d17ef509a68a07a0502799d1344",
    ],
    ["apps/web/scripts/campaign-weapon-attacks.mjs", undefined],
  ]) {
    const digest =
      historicalDigest ??
      createHash("sha256")
        .update(readFileSync(resolve(root, file)))
        .digest("hex");
    equipmentHash.update(JSON.stringify([file, digest]));
  }
  const equipmentRules = {
    ...spellLoadoutRules,
    packageVersion: dc20EquipmentRules.packageVersion,
    bundleDigest: equipmentHash.digest("hex"),
    schema: equippedDc20CharacterSchema,
    sheetDefinition: equippedDc20SheetDefinition,
    sheetInputs: equippedDc20SheetInputs,
    sheetFeatures: [...spellLoadoutRules.sheetFeatures, "starting-equipment"],
    weaponAttack: dc20EquipmentRules.weaponAttack,
  };
  const orderHash = createHash("sha256").update(equipmentRules.bundleDigest);
  for (const file of [
    `${targetedDirectory}/cleric-order.json`,
    `${targetedDirectory}/spell-tags.json`,
    "apps/web/src/lib/dc20-equipment.mjs",
    "apps/web/src/lib/dc20-order.mjs",
  ]) {
    const digest = createHash("sha256")
      .update(readFileSync(resolve(root, file)))
      .digest("hex");
    orderHash.update(JSON.stringify([file, digest]));
  }
  return {
    dnd5e: {
      ...dnd,
      systemId: legacySystem,
      edition: "2024",
      label: "D&D 5e (2024)",
      packageVersion: dnd.rulesPackage.manifest.version,
      schema: characterDocumentSchema,
      legacyCombat: true,
      targetedPresentations: targetedActionPresentation
        .array()
        .parse(readJson(resolve(root, "packages/content-srd-5.2.1/targeted-actions.json"))),
    },
    dc20: {
      ...equipmentRules,
      packageVersion: dc20OrderVersion,
      bundleDigest: orderHash.digest("hex"),
      schema: orderedDc20CharacterSchema,
      sheetDefinition: dc20OrderedSheetDefinition,
      sheetInputs: dc20OrderedSheetInputs,
      sheetFeatures: [...equipmentRules.sheetFeatures, "cleric-order"],
      previous: [equipmentRules, spellLoadoutRules, ...previous],
    },
  };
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

export function backfillCampaignPins(db, dnd) {
  // Pre-pin campaigns were all D&D. Existing digests remain authoritative.
  db.prepare(
    `INSERT INTO campaign_rules (campaign_id,system_id,edition,package_version,engine_version,bundle_digest)
     SELECT id,?,?,?,?,? FROM campaigns WHERE id NOT IN (SELECT campaign_id FROM campaign_rules)`,
  ).run(dnd.systemId, dnd.edition, dnd.packageVersion, dnd.engineVersion, dnd.bundleDigest);
}

export function resolveCampaignPin(systems, pin) {
  if (!pin || !Object.hasOwn(systems, pin.systemId)) return undefined;
  return campaignRuleVersions(systems[pin.systemId]).find(
    (rules) =>
      rules.edition === pin.edition &&
      (pin.packageVersion === null || rules.packageVersion === pin.packageVersion) &&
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
  return input?.system ?? input?.ruleset?.system ?? legacySystem;
}

export function parseRulesCharacter(rules, input) {
  const edition = input?.edition ?? input?.ruleset?.edition;
  if (
    documentSystem(input) !== rules.systemId ||
    (edition !== undefined && edition !== rules.edition)
  )
    throw new RequestError(409, `Choose a character for ${rules.label}.`);
  const parsed = rules.schema.safeParse(input);
  if (!parsed.success)
    throw new RequestError(
      400,
      rules.legacyCombat
        ? "Invalid character document."
        : parsed.error.issues.map(({ message }) => message).join(" "),
    );
  const character = parsed.data;
  let evaluation;
  if (rules.legacyCombat) {
    try {
      evaluation = evaluateCharacter({ character, packages: [rules.rulesPackage] });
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
