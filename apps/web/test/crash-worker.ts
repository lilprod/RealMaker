/** Enregistre en boucle jusqu'à être tué. */
import type { Project } from "@realmaker/contracts";
import { createProjectRepository } from "../src/platform/projects.ts";

addEventListener("message", async ({ data }: MessageEvent<{ database: string; versions: Project[] }>) => {
  const repository = createProjectRepository(data.database);
  for (let i = 0; ; i++) {
    await repository.save(data.versions[i % data.versions.length] as Project);
    postMessage(i);
  }
});
