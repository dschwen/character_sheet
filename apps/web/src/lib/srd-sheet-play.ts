import {
  applyDamage,
  applyHealing,
  clearConcentrationAndEffects,
  commitCharacterState,
  deathSaveStatus,
  endActiveEffects,
  proposeAction,
  proposeDeathSavingThrow,
  proposeMagicItemUse,
  proposeRest,
  resolveSavingThrowDamage,
  setActiveEffectActive,
  setActiveEffectSelection,
  setActiveEffectSelectionWithHitPointAdjustment,
  setActiveEffectWithHitPointBonus,
  setConditionActive,
  setExhaustion,
  setHeroicInspiration,
  setTemporaryHitPoints,
} from "@dnd/rules-core";
import { characterBuilderCatalog } from "./character-builder";
import { shortEntityName } from "./presentation";
import type { ActionUseRequest, RestRequest } from "@dnd/rules-api";
import type { FormField } from "./creation-form";
import {
  actionDiceRequest,
  actionMovementMessage,
  applyPostRollBonus,
  canApplyPostRollBonus,
  requiresCompletedD20Test,
} from "./action-roll";
import { actionTargeting, actionTargetingRequest, actionInstructions } from "./action-targeting";
import { abilities, numericFact, titleCase } from "./presentation";
import type { SheetContent } from "./sheet-content";
import { actionResponse } from "./srd-sheet-action-responses";
import { onHitAction } from "./srd-sheet-extra-damage";
import {
  button,
  checkbox,
  choices,
  numberField,
  object,
  select,
  strings,
  type SrdContext,
} from "./srd-sheet-context";

export function healthContent(ctx: SrdContext): SheetContent {
  const { character, evaluation, runtime } = ctx;
  const maximum = numericFact(evaluation, "hitPoints.maximum");
  const amount = ctx.number("health-amount", 1);
  const validAmount = Number.isSafeInteger(amount) && amount > 0;
  const temporary = ctx.number("temporary", character.state.temporaryHitPoints);
  const resolveSave = ctx.checked("resolve-save");
  const saveAbility =
    abilities.find((ability) => ability === ctx.text("incoming-ability")) ?? "dexterity";
  const outcome = ctx.text("incoming-outcome", "failure") === "success" ? "success" : "failure";
  const reactions =
    resolveSave && outcome === "failure" && evaluation.facts["actions.disabled"] !== true
      ? evaluation.inventory.filter(
          ({ power }) =>
            power?.kind === "saving-throw-reaction" &&
            power.available &&
            power.ability === saveAbility,
        )
      : [];
  const reaction = reactions.find(({ id }) => id === ctx.text("incoming-reaction"));
  const useReaction = () => {
    if (!reaction) return;
    const proposal = proposeMagicItemUse(ctx.input, {
      mode: "saving-throw-reaction",
      itemId: reaction.id,
      ability: saveAbility,
      outcome,
    });
    if (!proposal.applicable) throw new Error(proposal.reason);
    runtime.change("incoming-reaction", "");
    return proposal.nextCharacter;
  };
  const reactionMessage = reaction
    ? `${reaction.name} spent 1 charge. The saving throw succeeds.`
    : "";
  const saveDamage =
    resolveSave && validAmount
      ? resolveSavingThrowDamage(evaluation, {
          damage: amount,
          ability: saveAbility,
          outcome: reaction ? "success" : outcome,
          damageOnSuccess: ctx.text("incoming-success", "half") === "none" ? "none" : "half",
        })
      : undefined;
  const resistance = ctx.text("incoming-resistance");
  const reduced = evaluation.resistances.includes(resistance);
  const damage = reduced
    ? Math.floor((saveDamage?.damage ?? amount) / 2)
    : (saveDamage?.damage ?? amount);
  const dying = deathSaveStatus(character.state) === "dying";
  const sharesDamage = ctx.statuses.some(
    ({ id, body }) =>
      object(body).sharesIncomingDamage === true && character.state.activeEffectIds.includes(id),
  );
  return {
    type: "commands",
    help: `${String(character.state.currentHitPoints)} / ${String(maximum)} HP · ${String(character.state.temporaryHitPoints)} temporary HP`,
    fields: [
      numberField(
        "health-amount",
        resolveSave ? "Damage before saving throw (or healing amount)" : "Damage or healing amount",
        amount,
        1,
        9999,
        (value) => {
          runtime.change("health-amount", value);
        },
      ),
      checkbox("critical", "Critical damage", ctx.checked("critical"), (value) => {
        runtime.change("critical", value);
      }),
      checkbox("resolve-save", "Resolve damage from a saving throw", resolveSave, (value) => {
        runtime.change("resolve-save", value);
      }),
      ...(resolveSave
        ? [
            select(
              "incoming-ability",
              "Saving throw ability",
              saveAbility,
              choices(abilities),
              (value) => {
                runtime.change("incoming-ability", value);
                runtime.change("incoming-reaction", "");
              },
            ),
            select(
              "incoming-outcome",
              "Saving throw outcome",
              outcome,
              choices(["failure", "success"]),
              (value) => {
                runtime.change("incoming-outcome", value);
                runtime.change("incoming-reaction", "");
              },
            ),
            select(
              "incoming-success",
              "Damage on a successful saving throw",
              ctx.text("incoming-success", "half"),
              choices(["none", "half"]),
              (value) => {
                runtime.change("incoming-success", value);
              },
            ),
          ]
        : []),
      ...(reactions.length
        ? [
            select(
              "incoming-reaction",
              "Saving throw reaction",
              reaction?.id ?? "",
              [
                { id: "", label: "No reaction" },
                ...reactions.map(({ id, name }) => ({ id, label: name })),
              ],
              (id) => {
                runtime.change("incoming-reaction", id);
              },
            ),
          ]
        : []),
      ...(evaluation.resistances.length
        ? [
            select(
              "incoming-resistance",
              "Apply resistance to incoming damage",
              resistance,
              [{ id: "", label: "Unspecified" }, ...choices(evaluation.resistances)],
              (value) => {
                runtime.change("incoming-resistance", value);
              },
            ),
          ]
        : []),
      ...(dying
        ? [
            checkbox("death-turn", "Confirm start of turn", ctx.checked("death-turn"), (value) => {
              runtime.change("death-turn", value);
            }),
          ]
        : []),
      numberField("temporary", "Temporary Hit Points", temporary, 0, 9999, (value) => {
        runtime.change("temporary", value);
      }),
    ],
    commands: [
      button(
        "damage",
        validAmount && (resolveSave || reduced) ? `Apply ${String(damage)} damage` : "Apply damage",
        () => {
          if (!validAmount) {
            runtime.message("Enter a safe whole-number damage amount.");
            return;
          }
          const next = applyDamage(useReaction() ?? character, damage, undefined, {
            maximumHitPoints: maximum,
            critical: ctx.checked("critical"),
            concentrationEffectIds: ctx.linked(character.state.concentrationSpellId),
            ...(ctx.dropping ? { dropToOneEffectId: ctx.dropping.id } : {}),
          });
          const ward = ctx.dropping;
          const prevented = ward && !next.state.activeEffectIds.includes(ward.id);
          ctx.save(
            next,
            [
              reactionMessage,
              `${character.name} took ${String(damage)} damage.`,
              saveDamage?.explanation,
              prevented ? `${ctx.name(ward.id)} kept ${character.name} at 1 HP.` : "",
              sharesDamage && damage > 0
                ? `Apply ${String(damage)} damage to the caster’s sheet.`
                : "",
            ]
              .filter(Boolean)
              .join(" "),
          );
          runtime.change("critical", false);
          runtime.change("incoming-resistance", "");
        },
      ),
      ...(reaction
        ? [
            button("save-only", "Use reaction for save only", () => {
              const next = useReaction();
              if (!next) return;
              runtime.change("incoming-outcome", "success");
              ctx.save(next, reactionMessage, false, () => {
                runtime.change("incoming-outcome", outcome);
              });
            }),
          ]
        : []),
      button(
        "heal",
        "Heal",
        () => {
          ctx.save(
            applyHealing(character, amount, maximum),
            `${character.name} recovered up to ${String(amount)} Hit Points.`,
          );
        },
        !Number.isSafeInteger(amount) || amount < 1 || deathSaveStatus(character.state) === "dead",
      ),
      button(
        "temporary",
        "Set Temporary HP",
        () => {
          ctx.save(setTemporaryHitPoints(character, temporary), "Temporary Hit Points updated.");
        },
        !Number.isSafeInteger(temporary) || temporary < 0,
      ),
      ...(dying
        ? [
            button(
              "death-save",
              "Roll death saving throw",
              async () => {
                const roll = await runtime.rollCheck({
                  label: "Death saving throw",
                  testId: "deathSavingThrow",
                  modifier: 0,
                  mode: "normal",
                });
                const proposal = proposeDeathSavingThrow(ctx.input, {
                  kind: "roll",
                  naturalRoll: roll.kept,
                  total: roll.total,
                  startOfTurnConfirmed: ctx.checked("death-turn"),
                });
                if (proposal.applicable)
                  ctx.save(
                    commitCharacterState(character, proposal.nextState),
                    "Death saving throw applied.",
                  );
                else
                  runtime.message(
                    proposal.validations[0]?.message.en ?? "Death saving throw is unavailable.",
                  );
              },
              !ctx.checked("death-turn"),
            ),
          ]
        : []),
      button("undo", "Undo last state change", runtime.undo, !runtime.canUndo),
    ],
  };
}

export function conditionContent(ctx: SrdContext): SheetContent {
  const { character } = ctx;
  const rules = ctx.rulesPackage.entities.filter(({ kind }) => kind === "condition");
  const conditions = new Map(rules.map(({ id, body }) => [id, object(body)]));
  function breaks(id: string, seen = new Set<string>()): boolean {
    if (seen.has(id)) return false;
    seen.add(id);
    const body = conditions.get(id);
    return (
      body?.breaksConcentration === true ||
      strings(body?.grantsConditions).some((child) => breaks(child, seen))
    );
  }
  return {
    type: "commands",
    fields: [
      numberField("exhaustion", "Exhaustion", character.state.exhaustion, 0, 6, (value) => {
        if (Number.isInteger(value) && value >= 0 && value <= 6)
          ctx.save(setExhaustion(character, value), "Exhaustion updated.");
      }),
    ],
    commands: rules
      .filter(({ id }) => id !== "srd521.condition.exhaustion")
      .map(({ id }) => {
        const active = character.state.conditionIds.includes(id);
        const label = ctx.name(id);
        const suppressed =
          active &&
          ctx.evaluation.traces[`condition.${id.split(".").at(-1) ?? id}.suppressed`] !== undefined;
        return {
          ...button(id, suppressed ? `${label} · suppressed` : label, () => {
            ctx.save(
              setConditionActive(character, id, !active, undefined, breaks(id)),
              `${label} ${active ? "ended" : "applied"}.`,
            );
          }),
          pressed: active,
        };
      }),
  };
}

export function effectContent(ctx: SrdContext): SheetContent {
  const { character, evaluation, runtime } = ctx;
  const followUps = new Set(ctx.statuses.map(({ body }) => object(body).onEndStatusId));
  return {
    type: "cards",
    cards: ctx.statuses
      .filter(({ id }) => character.state.activeEffectIds.includes(id) || !followUps.has(id))
      .map(({ id, body: source }) => {
        const body = object(source);
        const label = ctx.name(id);
        const active = character.state.activeEffectIds.includes(id);
        const followUp = followUps.has(id);
        const blocked =
          !active &&
          object(body.armorClassCandidate).requiresUnarmored === true &&
          evaluation.facts["equipment.wearingArmor"] === true;
        const turnStart = object(body.turnStartTemporaryHitPoints);
        const turnStartMinimum = turnStart.minimum;
        const turnStartMaximum = turnStart.maximum;
        const turnStartLabel = turnStart.selectionLabel;
        const temporary =
          active &&
          typeof turnStartMinimum === "number" &&
          typeof turnStartMaximum === "number" &&
          typeof turnStartLabel === "string"
            ? { min: turnStartMinimum, max: turnStartMaximum, label: turnStartLabel }
            : undefined;
        const modifier = ctx.number(`${id}-temporary`, temporary?.min ?? 0);
        const protection = object(body.situationalProtection);
        const hitPoints = object(body.hitPointBonus);
        const base = typeof hitPoints.base === "number" ? hitPoints.base : undefined;
        const minimum =
          typeof hitPoints.minimumSelection === "number" ? hitPoints.minimumSelection : 1;
        const maximum =
          typeof hitPoints.maximumSelection === "number" ? hitPoints.maximumSelection : minimum;
        const rate =
          typeof hitPoints.perSelectedLevel === "number" ? hitPoints.perSelectedLevel : 0;
        const booleanChoice = body.abilityCheckAdvantageChoices !== undefined;
        const requiresSkill =
          Array.isArray(body.d20BonusDice) &&
          body.d20BonusDice.some((entry) => object(entry).selection === "skill");
        const options =
          base !== undefined
            ? Array.from({ length: maximum - minimum + 1 }, (_, offset) => String(minimum + offset))
            : requiresSkill
              ? Object.keys(evaluation.d20Tests).filter((testId) => testId.startsWith("skill."))
              : strings(body.abilityCheckAdvantageChoices ?? body.damageResistanceChoices);
        const option =
          character.state.activeEffectSelections[id] ??
          (active && requiresSkill ? "" : ctx.text(id, requiresSkill ? "" : options[0]));
        const benefit = (selection: string) => (base ?? 0) + (Number(selection) - minimum) * rate;
        return {
          id,
          title: label,
          detail: active ? "Active" : undefined,
          lines: active
            ? [
                ...(typeof body.description === "string" ? [body.description] : []),
                ...strings(body.assistedInstructions),
                ...(strings(protection.creatureTypes).length
                  ? ["Incoming attacks have Disadvantage."]
                  : []),
              ]
            : [],
          fields: [
            ...(options.length
              ? [
                  select(
                    id,
                    base !== undefined
                      ? `${label} slot level`
                      : requiresSkill
                        ? `${label} skill`
                        : booleanChoice
                          ? `${label} ability`
                          : `${label} damage type`,
                    option,
                    [
                      ...(requiresSkill ? [{ id: "", label: "Choose a skill" }] : []),
                      ...choices(options, (value) =>
                        base !== undefined
                          ? `Level ${value}`
                          : requiresSkill
                            ? (evaluation.d20Tests[value]?.name ?? ctx.name(value))
                            : titleCase(value),
                      ),
                    ],
                    (value) => {
                      if (!active) runtime.change(id, value);
                      else if (value === "") {
                        const selections = Object.fromEntries(
                          Object.entries(character.state.activeEffectSelections).filter(
                            ([statusId]) => statusId !== id,
                          ),
                        );
                        ctx.save(
                          {
                            ...character,
                            state: { ...character.state, activeEffectSelections: selections },
                          },
                          `${label} updated.`,
                        );
                      } else
                        ctx.save(
                          base !== undefined
                            ? setActiveEffectSelectionWithHitPointAdjustment(
                                character,
                                id,
                                value,
                                benefit(value) - benefit(option),
                                undefined,
                                ctx.dropping?.id,
                              )
                            : setActiveEffectSelection(character, id, value),
                          `${label} updated.`,
                        );
                    },
                  ),
                ]
              : []),
            ...(temporary
              ? [
                  select(
                    `${id}-temporary`,
                    `${label} ${temporary.label}`,
                    String(modifier),
                    choices(
                      Array.from({ length: temporary.max - temporary.min + 1 }, (_, index) =>
                        String(index + temporary.min),
                      ),
                      (value) => value,
                    ),
                    (value) => {
                      runtime.change(`${id}-temporary`, Number(value));
                    },
                  ),
                ]
              : []),
          ],
          commands: [
            {
              ...button(
                id,
                followUp ? `${label} ×` : label,
                () => {
                  const next =
                    base !== undefined
                      ? setActiveEffectWithHitPointBonus(
                          character,
                          id,
                          !active,
                          benefit(option),
                          option,
                          undefined,
                          ctx.dropping?.id,
                        )
                      : setActiveEffectActive(character, id, !active);
                  ctx.save(
                    !active && option && base === undefined
                      ? setActiveEffectSelection(next, id, option)
                      : next,
                    `${label} ${active ? "ended" : "applied"}.`,
                  );
                },
                blocked,
              ),
              title: blocked ? `${label} requires an unarmored recipient.` : undefined,
              pressed: active,
            },
            ...(temporary
              ? [
                  button("turn-start", "Apply turn start", () => {
                    ctx.save(
                      setTemporaryHitPoints(
                        character,
                        Math.max(modifier, character.state.temporaryHitPoints),
                      ),
                      `${label} turn-start Temporary HP applied.`,
                    );
                  }),
                ]
              : []),
          ],
        };
      }),
  };
}

export function recoveryContent(ctx: SrdContext): SheetContent {
  const { character, runtime } = ctx;
  const recorded = new Map(
    character.build.levels.flatMap(({ selectedFeatureChoices }) =>
      selectedFeatureChoices.map(({ choiceId, optionIds }) => [choiceId, optionIds[0]] as const),
    ),
  );
  const options = Object.values(characterBuilderCatalog(ctx.rulesPackage).classes)
    .flatMap(({ featureChoices }) => featureChoices)
    .filter(
      (choice) =>
        recorded.has(choice.id) &&
        choice.changeOn?.some((event) => event === "short-rest" || event === "long-rest"),
    );
  const rest = (event: RestRequest["event"], op?: RestRequest["spellSlotRecoveries"]) => {
    const featureChoiceReplacements = options.flatMap((choice) => {
      const option = ctx.text(choice.id);
      return choice.changeOn?.includes(event) && option && option !== recorded.get(choice.id)
        ? [{ choiceId: choice.id, optionIds: [option] }]
        : [];
    });
    const request: RestRequest = {
      event,
      featureChoiceReplacements,
      ...(op ? { spellSlotRecoveries: op } : {}),
    };
    const name = event === "short-rest" ? "Short Rest" : "Long Rest";
    return ctx.transition(proposeRest(ctx.input, request), `${name} applied.`, true);
  };
  const recoveries = (ctx.evaluation.spellSlotRecoveries ?? []).map((recovery) => {
    const { sourceId, name, maximumSlotLevel, maximumCombinedLevel, available } = recovery;
    const spent = (ctx.evaluation.spellcasting?.slots ?? []).filter(
      ({ level, expended }) => level <= maximumSlotLevel && expended > 0,
    );
    const fieldId = (level: number) => `${sourceId}:${String(level)}`;
    const slots = spent
      .map(({ level }) => ({
        level,
        count: ctx.number(fieldId(level), 0),
      }))
      .filter(({ count }) => count > 0);
    const total = slots.reduce((sum, { level, count }) => sum + level * count, 0);
    const fields: FormField[] = spent.map(({ level, expended }) =>
      select(
        fieldId(level),
        `${name} level ${String(level)} slots`,
        String(ctx.number(fieldId(level), 0)),
        Array.from({ length: expended + 1 }, (_, count) => ({
          id: String(count),
          label: String(count),
        })),
        (count) => {
          runtime.change(fieldId(level), Number(count));
        },
      ),
    );
    return { sourceId, name, maximumCombinedLevel, available, fields, slots, total };
  });
  return {
    type: "commands",
    fields: [
      ...options.map((choice) =>
        select(
          choice.id,
          `${shortEntityName(choice.id)} · choose for your next rest`,
          ctx.text(choice.id) === "" ? (recorded.get(choice.id) ?? "") : ctx.text(choice.id),
          choice.options.map(({ id, name }) => ({ id, label: name })),
          (value) => {
            runtime.change(choice.id, value);
          },
        ),
      ),
      ...recoveries.map(({ sourceId, name, maximumCombinedLevel, available, fields, total }) => ({
        id: sourceId,
        type: "group" as const,
        label: name,
        fields,
        appearance: "fieldset" as const,
        help: [
          available
            ? `Selected ${String(total)} of ${String(maximumCombinedLevel)} slot levels.`
            : "Spent until Long Rest.",
        ],
      })),
    ],
    commands: [
      ...(["short-rest", "long-rest"] as const).map((event) => {
        const name = event === "short-rest" ? "Short Rest" : "Long Rest";
        return button(event, `Take a ${name}`, () => {
          if (rest(event)) {
            for (const { id } of options) runtime.change(id, "");
          }
        });
      }),
      ...recoveries.map(
        ({ sourceId, name, slots, fields, available, total, maximumCombinedLevel }) =>
          button(
            sourceId,
            `Short Rest & ${name}`,
            () => {
              if (rest("short-rest", [{ sourceId, slots }])) {
                for (const { id } of [...options, ...fields]) runtime.change(id, "");
              }
            },
            !available || total < 1 || total > maximumCombinedLevel,
          ),
      ),
      button("inspiration", "Heroic inspiration", () => {
        ctx.save(
          setHeroicInspiration(character, !character.state.heroicInspiration),
          "Heroic inspiration updated.",
        );
      }),
      ...(character.state.concentrationSpellId
        ? [
            button("concentration", "End", () => {
              ctx.save(
                clearConcentrationAndEffects(
                  character,
                  ctx.linked(character.state.concentrationSpellId),
                ),
                "Concentration ended.",
              );
            }),
          ]
        : []),
      ...(ctx.dropping
        ? [
            button("ward", "Use against instant death", () => {
              if (ctx.dropping)
                ctx.save(
                  endActiveEffects(character, [ctx.dropping.id]),
                  `${ctx.name(ctx.dropping.id)} negated instant death.`,
                );
            }),
          ]
        : []),
    ],
  };
}

export function actionContent(ctx: SrdContext): SheetContent {
  const { evaluation, runtime } = ctx;
  return {
    type: "cards",
    cards: evaluation.actions
      .filter((action) => typeof action.parameters?.sneakAttackDiceCost !== "number")
      .map((action) => {
        const key = `action-${action.id}`;
        const title =
          typeof action.parameters?.label === "string"
            ? action.parameters.label
            : ctx.name(action.id);
        const response = actionResponse(ctx, action, title) ?? onHitAction(ctx, action, title);
        if (response) return response;
        const targeting = actionTargeting(action);
        const targetCount = ctx.number(`${key}-count`, 1);
        const confirmed = ctx.checked(`${key}-targets`);
        const needsRoll = requiresCompletedD20Test(action);
        const adjustable = typeof object(action.parameters?.variableSpend).minimum === "number";
        const amount = ctx.number(`${key}-amount`, 1);
        const dice = actionDiceRequest(action, evaluation, title);
        const modifier = dice?.modifier ?? 0;
        const rollPreview = dice
          ? `${needsRoll ? "Rolls" : "Heals"} ${String(dice.diceCount)}d${String(dice.diceSize)}${modifier === 0 ? "" : ` ${modifier > 0 ? "+" : "−"} ${String(Math.abs(modifier))}`}`
          : undefined;
        return {
          id: action.id,
          title,
          detail: action.actionEconomy ? titleCase(action.actionEconomy) : undefined,
          lines: [
            ...action.reasons,
            ...actionInstructions(action),
            ...(rollPreview ? [rollPreview] : []),
          ],
          fields: [
            ...(adjustable
              ? [
                  numberField(`${key}-amount`, "Amount", amount, 0, 9999, (value) => {
                    runtime.change(`${key}-amount`, value);
                  }),
                ]
              : []),
            ...(targeting
              ? [
                  numberField(`${key}-count`, "Number of targets", targetCount, 1, 100, (value) => {
                    runtime.change(`${key}-count`, value);
                  }),
                  checkbox(`${key}-targets`, "Confirm eligible targets", confirmed, (value) => {
                    runtime.change(`${key}-targets`, value);
                  }),
                ]
              : []),
          ],
          commands: [
            button(
              "use",
              dice ? "Use & roll" : "Use",
              async () => {
                if (adjustable && (!Number.isSafeInteger(amount) || amount < 1)) {
                  runtime.message("The resource amount must be a positive whole number.");
                  return;
                }
                const request: ActionUseRequest = {
                  actionId: action.id,
                  ...(adjustable ? { amount } : {}),
                };
                const previous = runtime.previousRoll;
                if (needsRoll && previous?.kind === "d20" && previous.testId)
                  request.completedD20Test = {
                    testId: previous.testId,
                    appliedActionIds: [...(previous.appliedActionIds ?? [])],
                  };
                const declaration = actionTargetingRequest(action, String(targetCount), confirmed);
                if (declaration) request.targeting = declaration;
                const roll = dice ? await runtime.rollPool(dice) : undefined;
                if (roll) request.rolls = [...roll.dice];
                const proposal = proposeAction(ctx.input, request);
                const gain =
                  proposal.nextState.currentHitPoints - ctx.character.state.currentHitPoints;
                const message = [
                  `${title} applied.`,
                  gain > 0 ? `Restored ${String(gain)} HP.` : "",
                  actionMovementMessage(action),
                  ...(proposal.guidance ?? []),
                ]
                  .filter(Boolean)
                  .join(" ");
                if (ctx.transition(proposal, message) && needsRoll && previous && roll) {
                  const result = applyPostRollBonus(action, previous, roll.dice, title);
                  if (result !== previous) {
                    runtime.showRoll(result);
                    runtime.message(
                      `${result.label} totals ${String(result.total)} after ${title}.`,
                    );
                  }
                }
              },
              !action.available ||
                (needsRoll && !canApplyPostRollBonus(action, runtime.previousRoll)),
            ),
          ],
        };
      }),
  };
}
