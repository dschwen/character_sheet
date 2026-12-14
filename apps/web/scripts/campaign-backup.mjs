import { DatabaseSync, backup } from "node:sqlite";
import { readdir, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

process.umask(0o077);
const directory = "/backups";
const source = "/data/campaign.sqlite";
const daily = () => new Date().toISOString().slice(0, 10);
async function snapshot() {
  const filename = "daily-" + daily() + ".sqlite";
  const existing = (await readdir(directory))
    .filter((name) => /^daily-\d{4}-\d{2}-\d{2}\.sqlite$/.test(name))
    .sort();
  if (existing.includes(filename)) return;
  const db = new DatabaseSync(source, { readOnly: true });
  const temp = join(directory, ".pending");
  try {
    await backup(db, temp);
  } finally {
    db.close();
  }
  const copy = new DatabaseSync(temp);
  try {
    if (
      copy.prepare("PRAGMA integrity_check").get().integrity_check !== "ok" ||
      copy.prepare("PRAGMA foreign_key_check").get() ||
      !copy.prepare("SELECT 1 FROM sqlite_schema WHERE name='users'").get()
    )
      throw new Error("Database verification failed");
  } finally {
    copy.close();
  }
  await rename(temp, join(directory, filename));
  console.info("Verified snapshot", filename);
  for (const name of existing.slice(0, -6)) await unlink(join(directory, name));
}

const once = process.argv.includes("--once");
do {
  try {
    await snapshot();
  } catch (error) {
    console.error("Backup failed", error.message);
    if (once) process.exitCode = 1;
  }
  if (!once) await sleep(3600000);
} while (!once);
