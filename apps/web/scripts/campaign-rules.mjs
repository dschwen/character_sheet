import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { authoringIrSchema, contentEntitySchema, packageManifestSchema } from "@dnd/content-schema";
import { characterDocumentSchema } from "@dnd/character-model";
import { evaluateCharacter } from "@dnd/rules-core";
import { RequestError } from "./campaign-errors.mjs";
import { targetedActionPresentation } from "../../../packages/system-workflows/targeted-actions.mjs";
import { composeReleases } from "../../../packages/system-workflows/releases.mjs";
import { loadSystem } from "../../../packages/system-workflows/system.mjs";
import { readJson, repositoryRoot } from "./campaign-files.mjs";
import { loadSystemReleases, systemRelease } from "./system-releases.mjs";

export { repositoryRoot };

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

export const legacySystem = "dnd5e";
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
      legacyCombat: false,
    }))
    .reverse();
  return { ...newest, previous };
}

export function loadCampaignSystems(root = repositoryRoot) {
  const releases = loadSystemReleases(root);
  return {
    [legacySystem]: {
      ...systemRelease(releases, legacySystem),
      rulesPackage: loadSrdPackage(root),
      schema: characterDocumentSchema,
      legacyCombat: true,
      targetedPresentations: targetedActionPresentation
        .array()
        .parse(readJson(resolve(root, "packages/content-srd-5.2.1/targeted-actions.json"))),
    },
    ...Object.fromEntries(
      [...releases.values()]
        .filter(({ systemId }) => systemId !== legacySystem)
        .map((system) => [system.systemId, loadDefinedSystem(releases, system)]),
    ),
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
