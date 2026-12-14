import { useEffect, useState } from "react";
import * as grimoireApi from "../api/grimoire";

const labelStyle = { display: "block", fontSize: "0.8rem", color: "var(--text-dim)", margin: "0.5rem 0 0.25rem" } as const;
const inputStyle = { width: "100%" } as const;

export function GrimoireSettingsSection() {
  const [config, setConfig] = useState<grimoireApi.GrimoirePublicConfig | null>(null);
  const [baseUrl, setBaseUrl] = useState("");
  const [publicUrl, setPublicUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [autoApprove, setAutoApprove] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [test, setTest] = useState<grimoireApi.GrimoireTestResult | null>(null);

  useEffect(() => {
    grimoireApi
      .getGrimoireConfig()
      .then((next) => {
        setConfig(next);
        setBaseUrl(next.baseUrl);
        setPublicUrl(next.publicUrl ?? "");
        setAutoApprove(next.autoApprove);
      })
      .catch((err) => setMessage(err instanceof Error ? err.message : "Failed to load Grimoire settings"));
  }, []);

  async function save(clearApiKey = false) {
    setSaving(true);
    setMessage(null);
    try {
      const next = await grimoireApi.saveGrimoireConfig({
        baseUrl,
        publicUrl,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(clearApiKey ? { clearApiKey: true } : {}),
        autoApprove,
      });
      setConfig(next);
      setBaseUrl(next.baseUrl);
      setPublicUrl(next.publicUrl ?? "");
      setAutoApprove(next.autoApprove);
      setApiKey("");
      setMessage(clearApiKey ? "Saved. The API key was removed." : "Saved.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section data-grimoire-settings style={{ marginTop: "2rem" }}>
      <h3>Grimoire</h3>
      <p style={{ color: "var(--text-dim)", fontSize: "0.85rem" }}>
        Optional. Import spells, monsters, and other compendium entries from a self-hosted{" "}
        <a href="https://github.com/hunter-read/grimoire" target="_blank" rel="noreferrer">
          Grimoire
        </a>{" "}
        server into Custom Content. The API key stays on this server and is never sent to the browser. Leave this
        blank and nothing changes for anyone.
      </p>
      {config && (
        <>
          <label style={labelStyle} htmlFor="grimoire-url">
            Server URL (for example http://grimoire.local:9481)
          </label>
          <input id="grimoire-url" style={inputStyle} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="http://grimoire.local:9481" />
          <label style={labelStyle} htmlFor="grimoire-public-url">
            Public Grimoire URL (optional, for example https://grimm.gliffy.tv)
          </label>
          <input
            id="grimoire-public-url"
            style={inputStyle}
            value={publicUrl}
            onChange={(e) => setPublicUrl(e.target.value)}
            placeholder="https://grimm.gliffy.tv"
          />
          <p style={{ color: "var(--text-dim)", fontSize: "0.8rem", margin: "0.25rem 0 0" }}>
            Reader links shown to people use this address. The server still calls the Server URL above. Leave this
            blank and those links use the Server URL too.
          </p>
          <label style={labelStyle} htmlFor="grimoire-key">
            API key {config.apiKeySet ? `(saved key ${config.apiKeyMasked}; leave blank to keep it)` : "(grim_…)"}
          </label>
          <input
            id="grimoire-key"
            style={inputStyle}
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={config.apiKeySet ? "Leave blank to keep the saved key" : "grim_…"}
          />
          <label style={{ display: "flex", gap: "0.4rem", alignItems: "center", marginTop: "0.75rem", fontSize: "0.9rem" }}>
            <input type="checkbox" checked={autoApprove} onChange={(e) => setAutoApprove(e.target.checked)} />
            Approve imported entries automatically
          </label>
          <p style={{ marginTop: "0.75rem" }}>
            <button type="button" disabled={saving} onClick={() => save(false)}>
              {saving ? "Saving…" : "Save"}
            </button>{" "}
            <button
              type="button"
              disabled={testing}
              onClick={async () => {
                setTesting(true);
                setTest(null);
                setMessage(null);
                try {
                  setTest(await grimoireApi.testGrimoireConnection({
                    baseUrl,
                    ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
                  }));
                } catch (err) {
                  setMessage(err instanceof Error ? err.message : "Test failed");
                } finally {
                  setTesting(false);
                }
              }}
            >
              {testing ? "Testing…" : "Test connection"}
            </button>{" "}
            {config.apiKeySet && (
              <button type="button" disabled={saving} onClick={() => save(true)}>
                Remove saved key
              </button>
            )}
          </p>
          {message && <p style={{ color: "var(--accent)" }}>{message}</p>}
          {test && (
            <div style={{ fontSize: "0.85rem" }}>
              <p style={{ color: test.ok ? "var(--success, green)" : "var(--danger)" }}>{test.detail}</p>
              {test.ok && test.packs.length === 0 && (
                <p style={{ color: "var(--text-dim)" }}>
                  Book search can still use the library. Content-pack import needs a pack: in Grimoire, an admin opens
                  Content packs and then Browse, or drops a pack in <code>character-content</code> and reloads.
                </p>
              )}
              <p>
                Catalog read: {test.permissions.catalog}. Compendium read: {test.permissions.compendium}.
              </p>
              {test.schemas.length > 0 && <p>Schemas: {test.schemas.join(", ")}</p>}
              {test.packs.length > 0 && (
                <ul>
                  {test.packs.map((pack) => (
                    <li key={pack.pack_id}>
                      {pack.name} ({pack.schema_id}) — {pack.entry_count} entries
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
