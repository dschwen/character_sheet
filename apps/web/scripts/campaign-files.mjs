import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";

export const repositoryRoot = basename(process.cwd()) === "web" ? resolve("../..") : process.cwd();

export const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
