import { z } from "zod";
import { RequestError } from "./campaign-errors.mjs";

const palette = ["#214f42", "#22568a", "#773a86", "#973c36", "#815010", "#304e94", "#854366"];
const defaultFaces = { lowFace: "1", highFace: "20" };
const maximumFaceLength = 24;
const faceSchema = z.string().trim().max(maximumFaceLength);
const styleSchema = z
  .object({
    color: z.string().regex(/^#[0-9a-f]{6}$/i),
    lowFace: faceSchema,
    highFace: faceSchema,
  })
  .strict();
const dieSizes = [4, 6, 8, 10, 12, 20, 100];
const maximumReplayDice = 40;
/** The dice of a roll, so other screens can replay it. Percentile dice keep 1 to 100. */
const diceSchema = z
  .array(
    z
      .object({
        size: z
          .number()
          .int()
          .refine((size) => dieSizes.includes(size)),
        values: z.array(z.number().int().min(1)).min(1),
      })
      .strict()
      .refine(({ size, values }) => values.every((value) => value <= size)),
  )
  .max(maximumReplayDice)
  .refine((groups) => groups.flatMap((group) => group.values).length <= maximumReplayDice);
export const rollInputsSchema = z
  .object({
    label: z.string().trim().min(1).max(240),
    expression: z.string().min(1).max(2000),
    detail: z.string().max(4000),
    total: z.number().int(),
    // Dice that cannot be replayed are left out; they never reject the roll.
    dice: z.unknown().optional(),
  })
  .strict();
const recordedRoll = z
  .object({
    requestId: z.uuid(),
    characterId: z.uuid().optional(),
    ...rollInputsSchema.shape,
  })
  .strict();

export function diceColor(db, userId) {
  const index = Number.parseInt(userId.slice(0, 8), 16) % palette.length;
  return (
    db.prepare("SELECT color FROM dice_preferences WHERE user_id=?").get(userId)?.color ??
    palette[index] ??
    palette[0]
  );
}

export function diceStyle(db, userId) {
  const faces = db.prepare("SELECT low,high FROM dice_faces WHERE user_id=?").get(userId);
  return {
    color: diceColor(db, userId),
    lowFace: faces?.low ?? defaultFaces.lowFace,
    highFace: faces?.high ?? defaultFaces.highFace,
  };
}

export function saveDiceStyle(db, userId, body) {
  const parsed = styleSchema.safeParse(body);
  if (!parsed.success)
    throw new RequestError(
      400,
      `Choose a six-digit hex dice color and up to ${String(maximumFaceLength)} characters for each face.`,
    );
  const { color, lowFace, highFace } = parsed.data;
  db.prepare(
    "INSERT INTO dice_preferences VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET color=excluded.color",
  ).run(userId, color.toLowerCase());
  db.prepare(
    "INSERT INTO dice_faces VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET low=excluded.low,high=excluded.high",
  ).run(userId, lowFace || defaultFaces.lowFace, highFace || defaultFaces.highFace);
  return diceStyle(db, userId);
}

/** The rolls a member may see: every public roll, and their own. A GM sees all of them. */
export const visibleRolls = `campaign_rolls r JOIN members v ON v.campaign_id=r.campaign_id
  WHERE r.campaign_id=? AND v.user_id=? AND (r.secret=0 OR r.user_id=v.user_id OR v.role='gm')`;

/** Whether the rolls of a GM are shown to the players. They are secret unless the GM chooses. */
export function gmRollsPublic(db, campaignId, userId) {
  return !!db
    .prepare("SELECT public FROM gm_roll_visibility WHERE campaign_id=? AND user_id=?")
    .get(campaignId, userId)?.public;
}

export function saveGmRollVisibility(db, campaignId, userId, body) {
  const parsed = z.object({ public: z.boolean() }).strict().safeParse(body);
  if (!parsed.success) throw new RequestError(400, "Choose whether players see your rolls.");
  db.prepare(
    "INSERT INTO gm_roll_visibility VALUES (?,?,?) ON CONFLICT(campaign_id,user_id) DO UPDATE SET public=excluded.public",
  ).run(campaignId, userId, parsed.data.public ? 1 : 0);
  return { public: parsed.data.public };
}

export function listCampaignRolls(db, campaignId, userId, role) {
  const rolls = db
    .prepare(
      `SELECT r.sequence,r.actor_name AS actor,r.character_name AS character,r.color,r.low_face AS lowFace,
       r.high_face AS highFace,r.label,r.expression,r.detail,r.total,r.dice,r.secret,r.user_id=v.user_id AS mine,
       r.created_at AS createdAt FROM ${visibleRolls} ORDER BY r.sequence DESC LIMIT 30`,
    )
    .all(campaignId, userId)
    .map(({ dice, secret, mine, ...roll }) => ({
      ...roll,
      secret: !!secret,
      mine: !!mine,
      ...(dice ? { dice: JSON.parse(dice) } : {}),
    }));
  return {
    revision: rolls[0]?.sequence ?? 0,
    rolls,
    ...(role === "gm" ? { gmRollsPublic: gmRollsPublic(db, campaignId, userId) } : {}),
  };
}

export function recordCampaignRoll(db, campaignId, user, role, body) {
  const parsed = recordedRoll.safeParse(body);
  if (!parsed.success) throw new RequestError(400, "Invalid dice result.");
  const { requestId, characterId, ...result } = parsed.data;
  let characterName = null;
  if (characterId) {
    const character = db
      .prepare("SELECT owner_id,name FROM characters WHERE campaign_id=? AND id=?")
      .get(campaignId, characterId);
    if (!character) throw new RequestError(404, "Campaign character not found.");
    if (character.owner_id !== user.id && role !== "gm")
      throw new RequestError(
        403,
        "Only the character owner or campaign GM can roll for this character.",
      );
    characterName = character.name;
  }
  return (
    appendCampaignRoll(db, campaignId, user, requestId, characterName, result) ??
    db
      .prepare(
        "SELECT sequence FROM campaign_rolls WHERE campaign_id=? AND user_id=? AND request_id=?",
      )
      .get(campaignId, user.id, requestId)
  );
}

export function appendCampaignRoll(db, campaignId, user, requestId, characterName, result) {
  const { label, expression, detail, total, dice } = result;
  const role = db
    .prepare("SELECT role FROM members WHERE campaign_id=? AND user_id=?")
    .get(campaignId, user.id)?.role;
  const secret = role === "gm" && !gmRollsPublic(db, campaignId, user.id);
  const style = diceStyle(db, user.id);
  const replay = diceSchema.safeParse(dice);
  const inserted = db
    .prepare(
      `INSERT INTO campaign_rolls (campaign_id,user_id,request_id,actor_name,character_name,color,low_face,high_face,secret,dice,label,expression,detail,total,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(campaign_id,user_id,request_id) DO NOTHING RETURNING sequence`,
    )
    .get(
      campaignId,
      user.id,
      requestId,
      user.name,
      characterName,
      style.color,
      style.lowFace,
      style.highFace,
      secret ? 1 : 0,
      dice !== undefined && replay.success ? JSON.stringify(replay.data) : null,
      label,
      expression,
      detail,
      total,
      new Date().toISOString(),
    );
  return inserted;
}
