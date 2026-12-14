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
export const rollInputsSchema = z
  .object({
    label: z.string().trim().min(1).max(240),
    expression: z.string().min(1).max(2000),
    detail: z.string().max(4000),
    total: z.number().int().safe(),
  })
  .strict();
const recordedRoll = z
  .object({
    requestId: z.string().uuid(),
    characterId: z.string().uuid().optional(),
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

export function listCampaignRolls(db, campaignId) {
  const rolls = db
    .prepare(
      `SELECT sequence,actor_name AS actor,character_name AS character,color,label,expression,detail,total,created_at AS createdAt
     FROM campaign_rolls WHERE campaign_id=? ORDER BY sequence DESC LIMIT 30`,
    )
    .all(campaignId);
  return { revision: rolls[0]?.sequence ?? 0, rolls };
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
  const { label, expression, detail, total } = result;
  const inserted = db
    .prepare(
      `INSERT INTO campaign_rolls (campaign_id,user_id,request_id,actor_name,character_name,color,label,expression,detail,total,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(campaign_id,user_id,request_id) DO NOTHING RETURNING sequence`,
    )
    .get(
      campaignId,
      user.id,
      requestId,
      user.name,
      characterName,
      diceColor(db, user.id),
      label,
      expression,
      detail,
      total,
      new Date().toISOString(),
    );
  return inserted;
}
