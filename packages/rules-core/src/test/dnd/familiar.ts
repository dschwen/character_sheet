import { readRule } from "./package-rules.js";

interface FamiliarStatBlock {
  page: number;
  armorClass: number;
  hitPoints: number;
  speed: string;
  senses: string;
  traits?: readonly string[];
  actions: readonly string[];
}

export const ordinaryFamiliarForms = () => readRule<string[]>("ordinaryFamiliarForms");
export const pactFamiliarForms = () => readRule<string[]>("pactFamiliarForms");

export function familiarStatBlock(form: string): FamiliarStatBlock | undefined {
  return readRule("familiarStatBlock", [form]);
}
