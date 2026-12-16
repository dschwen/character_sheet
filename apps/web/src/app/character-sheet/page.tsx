import { GeneratedCharacterSheet } from "../../components/generated-character-sheet";
import { loadWebData } from "../../lib/server-data";

export default function CharacterSheetPage() {
  return <GeneratedCharacterSheet rulesPackages={loadWebData().rulesPackages} />;
}
