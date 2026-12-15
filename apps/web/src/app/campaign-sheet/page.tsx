import { CampaignSheet } from "../../components/campaign-sheet";
import { campaignRuleVersions, loadCampaignSystems } from "../../../scripts/campaign-rules.mjs";

export default function CampaignSheetPage() {
  const systems = loadCampaignSystems();
  return (
    <CampaignSheet
      rulesPackages={Object.fromEntries(
        Object.entries(systems).flatMap(([system, rules]) =>
          "rulesPackage" in rules ? [[system, rules.rulesPackage]] : [],
        ),
      )}
      bundleDigests={Object.fromEntries(
        Object.entries(systems).map(([system, rules]) => [
          system,
          campaignRuleVersions<{ bundleDigest: string }>(rules).map(
            ({ bundleDigest }) => bundleDigest,
          ),
        ]),
      )}
    />
  );
}
