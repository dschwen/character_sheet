import type { CharacterDocument } from "@dnd/character-model";
import type { CharacterEvaluation, LoadedRulesPackage } from "@dnd/rules-api";
import {
  loadGuidedForms,
  type Draft,
  type GuidedForms,
} from "../../../../packages/system-workflows/guided-form.mjs";
import { bindCreation, type CreationSession } from "./creation-session";
import { entityLookup } from "./entity-lookup";
import { guidedFormModel } from "./guided-form-model";
import { rulesFunctions } from "./rules-functions";
import { storedCharacterSchema, type StoredCharacter } from "./stored-character";
import { manifestOf, rulesEngineOf } from "./system-packages.mjs";

/** Choices that a form starts from, such as the character it edits. */
export type FormOptions = Readonly<Record<string, unknown>>;

const loaded = new WeakMap<LoadedRulesPackage, GuidedForms>();

/** The forms of a rules package. Their formulas look up entities by ID and kind. */
export function packageForms(rulesPackage: LoadedRulesPackage): GuidedForms {
  const known = loaded.get(rulesPackage);
  if (known) return known;
  const forms = loadGuidedForms(manifestOf(rulesPackage).creation, {
    functions: { ...entityLookup(rulesPackage), rules: rulesFunctions(rulesPackage) },
  });
  loaded.set(rulesPackage, forms);
  return forms;
}

export interface FormPreview {
  character?: StoredCharacter;
  evaluation?: CharacterEvaluation;
  issues: string[];
}

/** Checks a draft and evaluates the character it describes. */
export function previewForm(
  rulesPackage: LoadedRulesPackage,
  id: string,
  draft: Draft,
  options: FormOptions,
): FormPreview {
  const form = packageForms(rulesPackage).form(id);
  const { manifest } = rulesPackage;
  const { releases } = manifestOf(rulesPackage);
  const context = {
    now: new Date().toISOString(),
    ruleset: {
      system: releases.systemId,
      edition: releases.edition,
      packages: [{ id: manifest.id, version: manifest.version, sha256: manifest.source.sha256 }],
    },
    ...options,
  };
  // The engine reads any system's document; its type names D&D's until documents are shared.
  const evaluate = (character: StoredCharacter) =>
    rulesEngineOf(rulesPackage).evaluate({
      character: character as CharacterDocument,
      packages: [rulesPackage],
    });
  try {
    const issues = form.issues(draft, context);
    if (issues.length > 0) return { issues };
    const evaluation = evaluate(storedCharacterSchema.parse(form.document(draft, context)));
    return {
      character: storedCharacterSchema.parse(form.document(draft, context, evaluation)),
      evaluation,
      issues: form.resultIssues(draft, context, evaluation),
    };
  } catch (error) {
    return { issues: [error instanceof Error ? error.message : "The preview failed."] };
  }
}

/** The finished character, or an error naming the first problem. */
export function completeForm(
  rulesPackage: LoadedRulesPackage,
  id: string,
  draft: Draft,
  options: FormOptions,
): StoredCharacter {
  const { character, issues } = previewForm(rulesPackage, id, draft, options);
  if (!character || issues.length > 0)
    throw new Error(issues[0] ?? "The character is not complete.");
  return character;
}

export function openPackageForm(
  rulesPackage: LoadedRulesPackage,
  id: string,
  options: FormOptions,
): CreationSession {
  const form = packageForms(rulesPackage).form(id);
  return bindCreation(
    form.start(options),
    (draft, update) => {
      const { evaluation, issues } = previewForm(rulesPackage, id, draft, options);
      return guidedFormModel(form.form(draft, options, evaluation, issues), (action, input) => {
        update((current) => form.act(current, action, input, options));
      });
    },
    (draft) => completeForm(rulesPackage, id, draft, options),
  );
}
