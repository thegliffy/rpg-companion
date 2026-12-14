import { useEffect, useState } from "react";
import * as adminApi from "../api/admin";

const labelStyle = { display: "block", fontSize: "0.8rem", color: "var(--text-dim)", margin: "0.5rem 0 0.25rem" } as const;
const inputStyle = { width: "100%" } as const;

export function AiSettingsSection() {
  const [settings, setSettings] = useState<adminApi.AiSettings | null>(null);
  const [llmUrl, setLlmUrl] = useState("");
  const [llmModel, setLlmModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [basicUser, setBasicUser] = useState("");
  const [basicPassword, setBasicPassword] = useState("");
  const [comfyUrl, setComfyUrl] = useState("");
  const [comfyCheckpoint, setComfyCheckpoint] = useState("");
  const [portraitCheckpoint, setPortraitCheckpoint] = useState("");
  const [comfyKey, setComfyKey] = useState("");
  const [comfyUser, setComfyUser] = useState("");
  const [comfyPassword, setComfyPassword] = useState("");
  const [checkpoints, setCheckpoints] = useState<string[]>([]);
  const [models, setModels] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [test, setTest] = useState<adminApi.AiTestResult | null>(null);

  useEffect(() => {
    adminApi
      .getAiSettings()
      .then((next) => {
        setSettings(next);
        setLlmUrl(next.llmUrl);
        setLlmModel(next.llmModel);
        setBasicUser(next.llmBasicUser);
        setComfyUrl(next.comfyUrl);
        setComfyCheckpoint(next.comfyCheckpoint);
        setPortraitCheckpoint(next.portraitCheckpoint);
        setComfyUser(next.comfyBasicUser);
      })
      .catch((err) => setMessage(err instanceof Error ? err.message : "Failed to load AI settings"));
  }, []);

  function draftAuth() {
    return {
      llmUrl,
      llmBasicUser: basicUser,
      ...(apiKey.trim() ? { llmApiKey: apiKey.trim() } : {}),
      ...(basicPassword ? { llmBasicPassword: basicPassword } : {}),
    };
  }

  async function save(clear: { key?: boolean; password?: boolean; comfyKey?: boolean; comfyPassword?: boolean } = {}) {
    setSaving(true);
    setMessage(null);
    try {
      const next = await adminApi.saveAiSettings({
        llmUrl,
        llmModel,
        llmBasicUser: basicUser,
        comfyUrl,
        comfyCheckpoint,
        portraitCheckpoint,
        comfyBasicUser: comfyUser,
        ...(comfyKey.trim() ? { comfyApiKey: comfyKey.trim() } : {}),
        ...(comfyPassword ? { comfyBasicPassword: comfyPassword } : {}),
        ...(clear.comfyKey ? { clearComfyApiKey: true } : {}),
        ...(clear.comfyPassword ? { clearComfyBasicPassword: true } : {}),
        ...(apiKey.trim() ? { llmApiKey: apiKey.trim() } : {}),
        ...(basicPassword ? { llmBasicPassword: basicPassword } : {}),
        ...(clear.key ? { clearLlmApiKey: true } : {}),
        ...(clear.password ? { clearLlmBasicPassword: true } : {}),
      });
      setSettings(next);
      setLlmUrl(next.llmUrl);
      setLlmModel(next.llmModel);
      setBasicUser(next.llmBasicUser);
      setComfyUrl(next.comfyUrl);
      setComfyCheckpoint(next.comfyCheckpoint);
      setPortraitCheckpoint(next.portraitCheckpoint);
      setComfyUser(next.comfyBasicUser);
      setApiKey("");
      setBasicPassword("");
      setComfyKey("");
      setComfyPassword("");
      setMessage(clear.key || clear.password ? "Saved. The secret was removed." : "Saved.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  if (!settings) return <p>Loading AI settings…</p>;

  return (
    <div style={{ maxWidth: 640 }}>
      <h3>AI backends</h3>
      <p style={{ color: "var(--text-dim)", fontSize: "0.85rem" }}>
        Backstory and portrait generation, plus book questions and imports. The chat URL is an OpenAI-compatible
        base such as Open WebUI's <code>/api</code> or Ollama's <code>/v1</code>. API keys and basic-auth passwords
        stay on this server. Load models can use a key you have typed but not saved. Test connections
        checks the saved settings.
      </p>
      <label style={labelStyle} htmlFor="llm-url">
        LLM base URL
      </label>
      <input id="llm-url" style={inputStyle} value={llmUrl} onChange={(event) => setLlmUrl(event.target.value)} placeholder="https://chat.example/api" />
      <label style={labelStyle} htmlFor="llm-key">
        API key or bearer token {settings.llmApiKeySet ? `(saved ${settings.llmApiKeyMasked}; leave blank to keep it)` : "(optional)"}
      </label>
      <input
        id="llm-key"
        style={inputStyle}
        type="password"
        autoComplete="off"
        value={apiKey}
        onChange={(event) => setApiKey(event.target.value)}
        placeholder={settings.llmApiKeySet ? "Leave blank to keep the saved key" : "sk-…"}
      />
      <label style={labelStyle} htmlFor="llm-user">
        Basic auth username (optional, when a reverse proxy asks for it)
      </label>
      <input id="llm-user" style={inputStyle} value={basicUser} onChange={(event) => setBasicUser(event.target.value)} autoComplete="off" />
      <label style={labelStyle} htmlFor="llm-pass">
        Basic auth password {settings.llmBasicPasswordSet ? `(saved ${settings.llmBasicPasswordMasked}; leave blank to keep it)` : "(optional)"}
      </label>
      <input
        id="llm-pass"
        style={inputStyle}
        type="password"
        autoComplete="off"
        value={basicPassword}
        onChange={(event) => setBasicPassword(event.target.value)}
        placeholder={settings.llmBasicPasswordSet ? "Leave blank to keep the saved password" : ""}
      />
      <label style={labelStyle} htmlFor="llm-model">
        Model
      </label>
      <input id="llm-model" style={inputStyle} list="llm-models" value={llmModel} onChange={(event) => setLlmModel(event.target.value)} />
      <datalist id="llm-models">
        {models.map((model) => (
          <option key={model} value={model} />
        ))}
      </datalist>
      <p>
        <button
          type="button"
          disabled={loadingModels}
          onClick={async () => {
            setLoadingModels(true);
            setMessage(null);
            try {
              const ids = await adminApi.loadAiModels(draftAuth());
              setModels(ids);
              if (ids.length === 1) setLlmModel(ids[0]);
              setMessage(ids.length ? `Loaded ${ids.length} model${ids.length === 1 ? "" : "s"}.` : "The server answered, but no models were listed.");
            } catch (err) {
              setMessage(err instanceof Error ? err.message : "Could not load models");
            } finally {
              setLoadingModels(false);
            }
          }}
        >
          {loadingModels ? "Loading models…" : "Load models"}
        </button>
      </p>

      <label style={labelStyle} htmlFor="comfy-url">
        ComfyUI server URL
      </label>
      <input id="comfy-url" style={inputStyle} value={comfyUrl} onChange={(event) => setComfyUrl(event.target.value)} />
      <label style={labelStyle} htmlFor="comfy-ckpt">
        ComfyUI checkpoint
      </label>
      <input id="comfy-ckpt" style={inputStyle} list="comfy-checkpoints" value={comfyCheckpoint} onChange={(event) => setComfyCheckpoint(event.target.value)} />
      <datalist id="comfy-checkpoints">
        {checkpoints.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <label style={labelStyle} htmlFor="portrait-ckpt">
        Portrait checkpoint (character portraits, built-in graph)
      </label>
      <input id="portrait-ckpt" style={inputStyle} list="comfy-checkpoints" value={portraitCheckpoint} onChange={(event) => setPortraitCheckpoint(event.target.value)} />
      <p>
        <button
          type="button"
          onClick={async () => {
            setMessage(null);
            try {
              const data = await fetch("/api/admin/settings/ai/comfy/checkpoints").then(async (res) => {
                if (!res.ok) throw new Error((await res.json()).error ?? "Could not list checkpoints");
                return res.json();
              });
              setCheckpoints(data.checkpoints ?? []);
              setMessage(data.checkpoints?.length ? `Found ${data.checkpoints.length} checkpoints.` : "ComfyUI answered, but no checkpoints were listed.");
            } catch (err) {
              setMessage(err instanceof Error ? err.message : "Could not list checkpoints");
            }
          }}
        >
          Load checkpoints
        </button>
      </p>
      <label style={labelStyle} htmlFor="comfy-key">
        ComfyUI API key {settings.comfyApiKeySet ? `(saved ${settings.comfyApiKeyMasked}; leave blank to keep it)` : "(optional)"}
      </label>
      <input id="comfy-key" style={inputStyle} type="password" autoComplete="off" value={comfyKey} onChange={(event) => setComfyKey(event.target.value)} />
      <label style={labelStyle} htmlFor="comfy-user">ComfyUI basic auth username (optional)</label>
      <input id="comfy-user" style={inputStyle} value={comfyUser} onChange={(event) => setComfyUser(event.target.value)} autoComplete="off" />
      <label style={labelStyle} htmlFor="comfy-pass">
        ComfyUI basic auth password {settings.comfyBasicPasswordSet ? `(saved ${settings.comfyBasicPasswordMasked})` : "(optional)"}
      </label>
      <input id="comfy-pass" style={inputStyle} type="password" autoComplete="off" value={comfyPassword} onChange={(event) => setComfyPassword(event.target.value)} />
      <label style={labelStyle} htmlFor="comfy-workflow">
        Custom workflow JSON (ComfyUI API format). Map nodes after upload from the file's node ids, or reset to the built-in graph.
      </label>
      <input
        id="comfy-workflow"
        type="file"
        accept="application/json"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          if (!file) return;
          setMessage(null);
          try {
            const workflow = JSON.parse(await file.text());
            const res = await fetch("/api/admin/settings/ai/comfy/workflow", {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ workflow }),
            });
            const body = await res.json();
            if (!res.ok) throw new Error(body.error ?? "Could not save the workflow");
            setMessage(`Workflow saved (${body.nodes?.length ?? 0} nodes).`);
          } catch (err) {
            setMessage(err instanceof Error ? err.message : "Could not read the workflow");
          }
        }}
      />

      <p style={{ marginTop: "0.75rem" }}>
        <button type="button" disabled={saving} onClick={() => save()}>
          {saving ? "Saving…" : "Save"}
        </button>{" "}
        <button
          type="button"
          disabled={testing}
          title="Uses the saved settings"
          onClick={async () => {
            setTesting(true);
            setTest(null);
            setMessage(null);
            try {
              setTest(await adminApi.testAiSettings());
            } catch (err) {
              setMessage(err instanceof Error ? err.message : "Test failed");
            } finally {
              setTesting(false);
            }
          }}
        >
          {testing ? "Testing…" : "Test connections"}
        </button>{" "}
        {settings.llmApiKeySet && (
          <button type="button" disabled={saving} onClick={() => save({ key: true })}>
            Remove API key
          </button>
        )}{" "}
        {settings.llmBasicPasswordSet && (
          <button type="button" disabled={saving} onClick={() => save({ password: true })}>
            Remove basic password
          </button>
        )}
      </p>
      {message && <p style={{ color: "var(--accent)" }}>{message}</p>}
      {test && (
        <ul style={{ fontSize: "0.85rem" }}>
          <li style={{ color: test.llm.ok ? "var(--success, green)" : "var(--danger)" }}>LLM: {test.llm.detail}</li>
          <li style={{ color: test.comfy.ok ? "var(--success, green)" : "var(--danger)" }}>ComfyUI: {test.comfy.detail}</li>
        </ul>
      )}
    </div>
  );
}
