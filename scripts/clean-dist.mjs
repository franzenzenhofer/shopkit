// Moves old dist/ and dist-cli/ into trash/ (never deletes) so every build starts empty.
import { existsSync, mkdirSync, renameSync } from "node:fs";

for (const dir of ["dist", "dist-cli"]) {
  if (existsSync(dir)) {
    mkdirSync("trash", { recursive: true });
    renameSync(dir, `trash/${dir}-${Date.now()}`);
  }
}
