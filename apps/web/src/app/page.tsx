import { GeneratedCharacterSheet } from "../components/generated-character-sheet";
import { loadWebData } from "../lib/server-data";

export default function Home() {
  const data = loadWebData();
  return <GeneratedCharacterSheet {...data} />;
}
