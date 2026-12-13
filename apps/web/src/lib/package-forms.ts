import { characterDocumentSchema, type CharacterDocument } from "@dnd/character-model";
import type { CharacterEvaluation, LoadedRulesPackage } from "@dnd/rules-api";
import { evaluateCharacter } from "@dnd/rules-core";
import dnd from "../../../../packages/content-srd-5.2.1/creation/index.mjs";
import {
  loadGuidedForms,
  type Draft,
  type GuidedForms,
} from "../../../../packages/system-workflows/guided-form.mjs";
import { bindCreation, type CreationSession } from "./creation-session";
import { guidedFormModel } from "./guided-form-model";

/** Choices that a form starts from, such as the character it edits. */
export type FormOptions = Readonly<Record<string, unknown>>;

const loaded = new WeakMap<LoadedRulesPackage, GuidedForms>();

/** The forms of a rules package. Their formulas look up entities by ID and kind. */
export function packageForms(rulesPackage: LoadedRulesPackage): GuidedForms {
  const known = loaded.get(rulesPackage);
  if (known) return known;
  const byId = new Map<unknown, LoadedRulesPackage["entities"][number]>();
  const byKind = new Map<unknown, LoadedRulesPackage["entities"][number][]>();
  for (const entity of rulesPackage.entities) {
    byId.set(entity.id, entity);
    byKind.set(entity.kind, [...(byKind.get(entity.kind) ?? []), entity]);
  }
  const forms = loadGuidedForms(dnd, {
    functions: {
      entity: (id: unknown) => byId.get(id),
      kind: (kind: unknown) => byKind.get(kind) ?? [],
    },
  });
  loaded.set(rulesPackage, forms);
  return forms;
}

export interface FormPreview {
  character?: CharacterDocument;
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
  const context = {
    now: new Date().toISOString(),
    ruleset: {
      system: "dnd5e",
      edition: "2024",
      packages: [{ id: manifest.id, version: manifest.version, sha256: manifest.source.sha256 }],
    },
    ...options,
  };
  const evaluate = (character: CharacterDocument) =>
    evaluateCharacter({ character, packages: [rulesPackage] });
  try {
    const issues = form.issues(draft, context);
    if (issues.length > 0) return { issues };
    const evaluation = evaluate(characterDocumentSchema.parse(form.document(draft, context)));
    return {
      character: characterDocumentSchema.parse(form.document(draft, context, evaluation)),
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
): CharacterDocument {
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
