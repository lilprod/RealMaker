/** Enregistre en boucle jusqu'à être tué. Lancé comme processus séparé. */
import { readFileSync } from "node:fs";
import { createProjectStore } from "../src/main/projects.ts";

const [directory = "", versionsFile = ""] = process.argv.slice(2);
const versions = JSON.parse(readFileSync(versionsFile, "utf8")) as string[];
const store = createProjectStore(() => directory);
for (let i = 0; ; i++) {
  await store.save(versions[i % versions.length]);
  process.stdout.write(".");
}
