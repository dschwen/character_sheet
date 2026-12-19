import { defaultBuild, makeDc20Character } from "../src/test/dc20-rules.mjs";
import { chooseOption, expect, expectChosen, openApp, openSection, test } from "./support";

test("advance through the shared form, undo, edit and reload the advanced character", async ({
  page,
}) => {
  await openApp(page);
  const rook = makeDc20Character("Rook", defaultBuild);
  rook.state.health = 7;
  rook.state.stamina = 1;
  await page.getByLabel("Import a character JSON file").setInputFiles({
    name: "rook.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(rook)),
  });
  await expect(page).toHaveURL(/\/character-sheet\?browser=/);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const form = page.getByRole("dialog", { name: "Level up" });
  const select = (name: string, id: string) =>
    chooseOption(form.getByLabel(name, { exact: true }), id);
  const advance = form.getByRole("button", { name: "Advance to level 2" });
  await button("Level up").click();
  await expect(advance).toBeDisabled();
  await select("Character path", "martial");
  await select("Talent", "attributes");
  await select("First attribute +1", "Might");
  await select("Second attribute +1", "Agility");
  await form.getByRole("checkbox", { name: "Heroic Bash" }).check();
  await expect(form.getByRole("alert")).toContainText("cannot exceed 3");
  await select("First attribute +1", "Agility");
  await advance.click();
  await expect(page.getByLabel("Health (13 max)")).toHaveValue("9");
  await expect(page.getByLabel("Stamina points (3 max)")).toHaveValue("2");
  await expect(page.getByRole("heading", { name: "Adaptive Tactics" })).toBeVisible();
  await expect(button("Level up")).toBeEnabled();
  await button("Undo").click();
  await expect(page.getByLabel("Health (11 max)")).toHaveValue("7");
  await button("Level up").click();
  await select("Character path", "spellcaster");
  await select("Talent", "ancestry");
  await select("Spell list class", "Cleric");
  await form.getByRole("checkbox", { name: "Heal", exact: true }).check();
  await advance.click();
  await expect(page.getByLabel("Mana points (3 max)")).toHaveValue("3");
  await button("Edit character").click();
  const editor = page.getByRole("dialog", { name: "Edit DC20 character" });
  await editor.getByLabel("Character name").fill("Rook II");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "Rook II", exact: true })).toBeVisible();
  await page.reload();
  await expect(button("Level up")).toBeEnabled();
  await button("Level up").click();
  const finish = form.getByRole("button", { name: "Advance to level 3" });
  await chooseOption(form.getByRole("combobox", { name: "Subclass", exact: true }), "hero");
  await select("Level 3 attribute +1", "Intelligence");
  await form.getByRole("checkbox", { name: "Parry", exact: true }).check();
  await form.getByRole("button", { name: "Masteries", exact: true }).click();
  await form.getByRole("checkbox", { name: "Awareness", exact: true }).check();
  await finish.click();
  await expect(page.getByRole("heading", { name: "Hero · Hero’s Resolve" })).toBeVisible();
  await expect(page.getByLabel("Health (15 max)")).toHaveValue("11");
  await expect(page.getByLabel("Stamina points (3 max)")).toHaveValue("2");
  await button("Level up").click();
  await select("Character path", "martial");
  await select("Talent", "adept");
  await select("Second-level feature", "meta");
  const finishFourth = form.getByRole("button", { name: "Advance to level 4" });
  await expect(finishFourth).toBeDisabled();
  await expect(form.getByRole("checkbox", { name: "Parry", exact: true })).toHaveCount(0);
  for (const name of ["Brace", "Careful", "Distant"])
    await form.getByRole("checkbox", { name, exact: true }).check();
  await finishFourth.click();
  await expect(page.getByLabel("Health (17 max)")).toHaveValue("13");
  await expect(page.getByLabel("Stamina points (4 max)")).toHaveValue("3");
  await expect(button("Level up")).toBeDisabled();

  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Martial path · Adept Multiclass" }),
  ).toBeVisible();
  await expect(page.getByText("Meta Magic · Careful, Distant", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hero · Hero’s Resolve" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Adaptive Tactics" })).toBeVisible();
  await openSection(page, "Spellcasting");
  await expect(page.getByRole("heading", { name: "Heal", exact: true })).toBeVisible();
});

test("new Hunter choices constrain Expanded Terrains and survive changing talents", async ({
  page,
}) => {
  await openApp(page);
  await page.getByRole("button", { name: "New character", exact: true }).click();
  await page.getByRole("button", { name: "DC20 Beta 0.10" }).click();
  const create = page.getByRole("dialog", { name: "Create a DC20 character" });
  await create.getByLabel("Character name").fill("Juniper");
  await chooseOption(create.getByLabel("Class", { exact: true }), "Hunter");
  await create.getByRole("button", { name: "Class features", exact: true }).click();
  await create.getByRole("checkbox", { name: "Mountain", exact: true }).uncheck();
  await create.getByRole("checkbox", { name: "Grassland", exact: true }).check();
  await create.getByRole("button", { name: "Review", exact: true }).click();
  await create.getByRole("button", { name: "Create character", exact: true }).click();
  await expect(page.getByText("Favored terrain · Coast, Grassland")).toBeVisible();
  await page.getByRole("button", { name: "Level up", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Level up" });
  const select = (name: string, id: string) =>
    chooseOption(form.getByLabel(name, { exact: true }), id);
  await select("Character path", "martial");
  await select("Talent", "expanded-terrains");
  await expect(form.getByRole("checkbox", { name: "Coast", exact: true })).toHaveCount(0);
  await form.getByRole("checkbox", { name: "Desert", exact: true }).check();
  await form.getByRole("checkbox", { name: "Jungle", exact: true }).check();
  await form.getByRole("checkbox", { name: "Parry", exact: true }).check();
  await form.getByRole("button", { name: "Advance to level 2" }).click();
  await expect(page.getByText("Favored terrain · Coast, Grassland, Desert, Jungle")).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.getByRole("button", { name: "Level up", exact: true }).click();
  await select("Character path", "martial");
  await select("Talent", "novice");
  await select("First-level feature", "stance");
  await form.getByRole("checkbox", { name: "Parry", exact: true }).check();
  await form.getByRole("checkbox", { name: "Bull", exact: true }).uncheck();
  await form.getByRole("checkbox", { name: "Wolf", exact: true }).check();
  await form.getByRole("button", { name: "Advance to level 2" }).click();
  await expect(page.getByText("Stances · Bear, Wolf")).toBeVisible();
  const stance = page.getByLabel("Active Monk stance", { exact: true });
  const terrain = page.getByLabel("Current favored terrain", { exact: true });
  await chooseOption(stance, "Wolf");
  await chooseOption(terrain, "Grassland");
  await page.reload();
  await expectChosen(stance, "Wolf");
  await expectChosen(terrain, "Grassland");
  await expect(page.getByText(/Move one space free/)).toBeVisible();
  await expect(page.getByText("Stances · Bear, Wolf")).toBeVisible();
  await expect(page.getByText("Favored terrain · Coast, Grassland")).toBeVisible();
  await expect(page.getByText(/Monk · Monk Stance/)).toBeVisible();
});

test("level 4 Expanded Order keeps earlier domains and discards unused choices", async ({
  page,
}) => {
  await openApp(page);
  const character = makeDc20Character("Dawn", {
    ...defaultBuild,
    className: "Cleric",
    level: 3,
    spells: ["heal", "mass-heal", "bless", "light"].map((id) => "dc20.spell." + id),
    order: {
      divineDamage: "Radiant",
      first: { domain: "life" },
      second: { domain: "peace", maneuver: "parry" },
    },
    advancement: { path: "martial", talent: "ancestry", maneuvers: ["heroic-bash"] },
    specialization: { subclass: "priest", attribute: "Intelligence", spells: ["dc20.spell.bane"] },
  });
  await page.getByLabel("Import a character JSON file").setInputFiles({
    name: "dawn.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(character)),
  });
  await expect(page).toHaveURL(/\/character-sheet\?browser=/);
  await page.getByRole("button", { name: "Level up", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Level up" });
  const select = (label: string, value: string) =>
    chooseOption(form.getByLabel(label, { exact: true }), value);
  await select("Character path", "martial");
  await form.getByRole("checkbox", { name: "Brace", exact: true }).check();
  await select("Talent", "expanded-order");
  const finish = form.getByRole("button", { name: "Advance to level 4" });
  await expect(finish).toBeDisabled();
  await expect(form.getByLabel("Domain 1", { exact: true })).toHaveCount(0);
  await select("Domain 3", "knowledge");
  await select("Domain 4", "death");
  await expect(finish).toBeEnabled();
  await select("Talent", "skills");
  await expect(form.getByLabel("Domain 3", { exact: true })).toHaveCount(0);
  await select("Talent", "expanded-order");
  await expect(finish).toBeDisabled();
  await select("Domain 3", "knowledge");
  await select("Domain 4", "death");
  await finish.click();
  await expect(page.getByRole("heading", { name: "Martial path · Expanded Order" })).toBeVisible();
  await page.getByRole("button", { name: "Edit character", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Edit DC20 character" });
  for (const [index, name] of ["life", "peace", "knowledge", "death"].entries()) {
    await expectChosen(editor.getByLabel("Domain " + String(index + 1), { exact: true }), name);
  }
});

test("Paragon talent resets on subclass change and persists through reload", async ({ page }) => {
  await openApp(page);
  const character = makeDc20Character("Oak", {
    ...defaultBuild,
    level: 2,
    advancement: { path: "martial", talent: "ancestry", maneuvers: ["heroic-bash"] },
  });
  await page.getByLabel("Import a character JSON file").setInputFiles({
    name: "oak.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(character)),
  });
  await expect(page).toHaveURL(/\/character-sheet\?browser=/);
  await page.getByRole("button", { name: "Level up", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Level up" });
  const subclass = form.getByRole("combobox", { name: "Subclass", exact: true });
  const talent = form.getByLabel("Paragon talent", { exact: true });
  await chooseOption(subclass, "paragon");
  await chooseOption(talent, "resolve");
  await chooseOption(subclass, "hero");
  await expect(talent).toHaveCount(0);
  await chooseOption(subclass, "paragon");
  await expectChosen(talent, "");
  await chooseOption(talent, "resolve");
  await chooseOption(form.getByLabel("Level 3 attribute +1", { exact: true }), "Agility");
  await form.getByRole("checkbox", { name: "Parry", exact: true }).check();
  await form.getByRole("button", { name: "Masteries", exact: true }).click();
  await expect(form.getByText(/5 trade points/)).toBeVisible();
  await form.getByRole("button", { name: "Advance to level 3" }).click();
  await expect(page.getByRole("heading", { name: "Paragon · Novice Paragon" })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Champion’s Resolve · p. 156", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit character", exact: true }).click();
  await expectChosen(page.getByLabel("Paragon talent", { exact: true }), "resolve");
});
