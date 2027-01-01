import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

let loaded = false;

export function loadEnv() {
  if (loaded) return;
  loaded = true;
  const envPath = fileURLToPath(new URL("../.env", import.meta.url));
  if (existsSync(envPath) && typeof process.loadEnvFile === "function") {
    // Existing shell environment variables take precedence over .env.
    process.loadEnvFile(envPath);
  }
}
