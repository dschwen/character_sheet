import dnd from "../../../../packages/content-srd-5.2.1/index.mjs";
import dc20 from "../../../../packages/content-dc20-0.10/index.mjs";
import gumshoe from "../../../../packages/content-gumshoe-srd/index.mjs";

// The installed packages. Their rules, sheets and forms run on the shared engine. Add a package
// here to install it in the browser; the campaign server finds packages on disk.
export const manifests = [dnd, dc20, gumshoe];
