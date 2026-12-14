import { GrimoireClient } from "./client.js";
import { getGrimoireSecrets } from "./settings.js";

export function configuredGrimoire(): { client: GrimoireClient; baseUrl: string } | null {
  const secrets = getGrimoireSecrets();
  if (!secrets.baseUrl || !secrets.apiKey) return null;
  return { client: new GrimoireClient(secrets.baseUrl, secrets.apiKey), baseUrl: secrets.baseUrl };
}
