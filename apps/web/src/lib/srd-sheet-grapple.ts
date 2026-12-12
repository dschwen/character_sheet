import {
  creatureSizes,
  resolveGrappleMovement,
  type GrappledTargetAttackRequest,
} from "@dnd/rules-core";
import type { FormField } from "./creation-form";
import { grappledTargetRollRequest, punchAndGrabDamageRequest } from "./grappling";
import type { SheetContent } from "./sheet-content";
import {
  button,
  checkbox,
  choices,
  numberField,
  select,
  type SrdContext,
} from "./srd-sheet-context";

const hitConfirmations = [
  ["hit", "This Unarmed Strike hit a creature"],
  ["action", "The hit was part of the Attack action, not a Bonus Action or Reaction"],
  ["turn", "This is my turn"],
  ["unused", "This benefit is unused this turn"],
  ["hand", "I have a free hand to grab this creature"],
  ["reach", "The target is within my Unarmed Strike reach"],
  ["eligible", "The DM confirms this target can be grappled"],
] as const;
const defaultSize = "medium";

export function grappleContent(ctx: SrdContext): SheetContent {
  const { evaluation, runtime } = ctx;
  return {
    type: "cards",
    cards: (evaluation.grappleBenefits ?? []).map((benefit) => {
      const { sourceId, sourceName, damageAndGrapple, movement, targetAdvantage } = benefit;
      const key = (id: string) => `${sourceId}:${id}`;
      const change = (id: string, value: string | number | boolean) => {
        runtime.change(key(id), value);
      };
      const checked = (id: string) => ctx.checked(key(id));
      const clearHit = () => {
        for (const [id] of hitConfirmations) change(id, false);
      };
      const confirm = (id: string, label: string) =>
        checkbox(key(id), label, checked(id), (value) => {
          change(id, value);
        });
      const targetName = ctx.text(key("target"));
      const foundSize = (id: string, fallback: (typeof creatureSizes)[number]) =>
        creatureSizes.find((size) => ctx.text(key(id)) === size) ?? fallback;
      const size = foundSize(
        "size",
        creatureSizes.find((value) => evaluation.facts["species.size"] === value) ?? defaultSize,
      );
      const targetSize = foundSize("target-size", defaultSize);
      const sizes = {
        sourceId,
        targetName,
        currentSize: size,
        targetSize,
        sizesConfirmed: true as const,
      };
      const distance = ctx.number(key("distance"), 5);
      const critical = checked("critical");
      const unusable =
        !targetName.trim() ||
        evaluation.facts["actions.disabled"] === true ||
        evaluation.facts["deathSave.dead"] === true ||
        evaluation.validations.some(({ severity }) => severity === "error");
      const unarmed = evaluation.attacks.find(
        ({ properties }) =>
          damageAndGrapple && properties.includes(damageAndGrapple.attackProperty),
      );
      const adjustableDamage = unarmed?.damage.alternativeTypes?.length;
      const damageType = ctx.text(key("type"), unarmed?.damage.type);
      const sources = new Set([
        ...(evaluation.spellcasting ? [evaluation.spellcasting.classId] : []),
        ...evaluation.spells.flatMap(({ castingOptions }) =>
          (castingOptions ?? []).map(({ sourceId }) => sourceId),
        ),
      ]);
      const attacks: {
        id: string;
        label: string;
        attack: GrappledTargetAttackRequest["attack"];
      }[] = [
        ...evaluation.attacks.map(({ id, name }) => ({
          id,
          label: name,
          attack: { kind: "weapon" as const, attackId: id },
        })),
        ...[...sources].map((id) => ({
          id: `spell:${id}`,
          label: `Spell attack · ${ctx.name(id)}`,
          attack: { kind: "spell" as const, castingSourceId: id },
        })),
      ];
      const choice = attacks.find(({ id }) => id === ctx.text(key("attack"))) ?? attacks[0];
      const sizeField = (id: string, label: string, value: string) =>
        select(key(id), label, value, choices(creatureSizes), (next) => {
          change(id, next);
          change("sizes", false);
          clearHit();
        });
      const target: FormField = {
        id: key("target"),
        type: "text",
        label: "Target creature",
        value: targetName,
        change: (value) => {
          change("target", value);
          change("sizes", false);
          change("held", false);
          change("status", "");
          clearHit();
        },
      };
      const grapple = unarmed?.grapple;
      return {
        id: sourceId,
        title: sourceName,
        groupLabel: `${sourceName} declared combat benefits`,
        status: ctx.text(key("status")),
        lines: [targetAdvantage?.instructions, movement?.instructions].filter(
          (line): line is string => !!line,
        ),
        fields: [
          target,
          confirm(
            "held",
            "This specific creature is currently Grappled by me, not by someone else",
          ),
          ...(targetAdvantage && choice
            ? [
                select(key("attack"), "Declared attack", choice.id, attacks, (id) => {
                  change("attack", id);
                }),
                confirm("advantage", "Any additional situational Advantage applies"),
                confirm("disadvantage", "Any additional situational Disadvantage applies"),
              ]
            : []),
          ...(movement || damageAndGrapple
            ? [
                sizeField("size", "My current size", size),
                sizeField("target-size", "Target current size", targetSize),
                confirm("sizes", "I confirm both current sizes, including transformations"),
              ]
            : []),
          ...(unarmed
            ? [
                ...hitConfirmations.map(([id, label]) => confirm(id, label)),
                ...(adjustableDamage
                  ? [
                      select(
                        key("type"),
                        "Unarmed damage type",
                        damageType,
                        choices([unarmed.damage.type, ...(unarmed.damage.alternativeTypes ?? [])]),
                        (next) => {
                          change("type", next);
                        },
                      ),
                    ]
                  : []),
                confirm("critical", "Critical hit (double damage dice only)"),
              ]
            : []),
          ...(movement
            ? [
                numberField(
                  key("distance"),
                  "Distance to move (feet)",
                  distance,
                  0,
                  Number.MAX_SAFE_INTEGER,
                  (value) => {
                    change("distance", value);
                  },
                ),
              ]
            : []),
        ],
        commands: [
          button("explain", `Explain ${sourceName} benefits`, () => {
            ctx.inspect(benefit.traceId);
          }),
          ...(grapple
            ? [
                button(
                  "explain-save",
                  `Grapple save DC ${String(grapple.difficultyClass)} · Explain`,
                  () => {
                    ctx.inspect(grapple.traceId, [{ label: "Ability", value: grapple.ability }]);
                  },
                ),
              ]
            : []),
          ...(targetAdvantage && choice
            ? [
                button(
                  "target-attack",
                  "Roll attack against declared grappled target",
                  async () => {
                    const request = grappledTargetRollRequest(
                      evaluation,
                      {
                        sourceId,
                        targetName,
                        targetGrappledByYouConfirmed: true,
                        attack: choice.attack,
                        additionalAdvantage: checked("advantage"),
                        additionalDisadvantage: checked("disadvantage"),
                      },
                      choice.attack.kind === "spell" ? choice.label : `${choice.label} attack`,
                    );
                    change("held", false);
                    change("advantage", false);
                    change("disadvantage", false);
                    await runtime.rollCheck(request);
                  },
                  unusable || !checked("held"),
                ),
              ]
            : []),
          ...(unarmed
            ? [
                button(
                  "punch",
                  "Resolve Damage and Grapple",
                  async () => {
                    const request = punchAndGrabDamageRequest(evaluation, {
                      ...sizes,
                      attackId: unarmed.id,
                      critical,
                      damageType,
                      hitCreatureConfirmed: true,
                      attackActionConfirmed: true,
                      ownTurnConfirmed: true,
                      unusedThisTurnConfirmed: true,
                      freeHandConfirmed: true,
                      withinReachConfirmed: true,
                      targetEligibleConfirmed: true,
                    });
                    const result = request.pool ? await runtime.rollPool(request.pool) : undefined;
                    const instructions = request.result.instructions;
                    const fixed =
                      !request.pool && critical
                        ? " Fixed damage has no damage dice to double."
                        : "";
                    change(
                      "status",
                      `${sourceName}: ${String(result?.total ?? request.fixedDamage)} Unarmed Strike ${request.result.damage.type} damage. ${instructions}${fixed} Do not apply a second ordinary damage roll for this same hit.`,
                    );
                    change("sizes", false);
                    change("critical", false);
                    clearHit();
                  },
                  unusable || !checked("sizes") || hitConfirmations.some(([id]) => !checked(id)),
                ),
              ]
            : []),
          ...(movement
            ? [
                button(
                  "move",
                  "Show grapple movement cost",
                  () => {
                    const result = resolveGrappleMovement(evaluation, {
                      ...sizes,
                      targetGrappledByYouConfirmed: true,
                      distanceFeet: distance,
                    });
                    change("status", result.instructions);
                  },
                  unusable || !checked("held") || !checked("sizes"),
                ),
              ]
            : []),
        ],
      };
    }),
  };
}
