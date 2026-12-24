import { Check, ChevronRight, Cloud, ExternalLink, Key, Languages, HardDrive, Rocket, AlertTriangle } from "lucide-react";
import { useEffect, useState } from "react";
import type { ForgeHubClient } from "../api";
import { LANGUAGES } from "../i18n";
import { useContext } from "react";
import { LangContext } from "../i18n";
import { withReferral } from "../utils/hubUrl";

interface Props {
  client: ForgeHubClient;
  onDone: () => void;
}

const WORKERS = [
  { name: "MiniMax H3", desc: "Video+audio (T2V/I2V/FL2V/R2V)", url: "https://console.runpod.io/hub/huchukato/runpod-minimax-h3" },
  { name: "LTX 2.5", desc: "Video+audio, pose loops, fast", url: "https://console.runpod.io/hub/huchukato/runpod-ltx-25" },
  { name: "Qwen Image 2.1", desc: "T2I, edit, Pony checkpoints", url: "https://console.runpod.io/hub/huchukato/runpod-qwen21" },
  { name: "Audiobook TTS", desc: "Long-form TTS → MP3 chapters", url: "https://console.runpod.io/hub/huchukato/runpod-audiobook" },
];

export default function OnboardingWizard({ client, onDone }: Props) {
  const { lang, setLang } = useContext(LangContext);
  const [step, setStep] = useState(0);
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [liveEndpoints, setLiveEndpoints] = useState<string[] | null>(null);
  const [s3Id, setS3Id] = useState("");
  const [s3Secret, setS3Secret] = useState("");
  const [s3Bucket, setS3Bucket] = useState("");
  const [s3Dc, setS3Dc] = useState("");
  const [cloudKey, setCloudKey] = useState("");
  const [cloudTest, setCloudTest] = useState<string | null>(null);
  const [cloudTesting, setCloudTesting] = useState(false);
  const [volumes, setVolumes] = useState<import("../api").RunpodVolume[] | null>(null);

  useEffect(() => {
    if (step !== 4 && step !== 5) return;
    if (step === 4) {
      client.getRunpodEndpoints()
        .then((eps) => setLiveEndpoints(eps.map((e) => e.name)))
        .catch(() => setLiveEndpoints(null));
    } else if (volumes === null) {
      client.getRunpodVolumes()
        .then(setVolumes)
        .catch(() => setVolumes([]));
    }
  }, [step]);

  const saveKey = async () => {
    if (!apiKey.trim()) return setErr("API key required — oppure salta questo step");
    setSaving(true);
    setErr("");
    try {
      await client.saveSettings({ runpod_api_key: apiKey.trim() });
      setStep(2);
    } catch (e) {
      setErr(String(e));
    } finally {
      setSaving(false);
    }
  };

  const saveS3 = async () => {
    if (!s3Id.trim() && !s3Secret.trim() && !s3Bucket.trim()) return setStep(6);
    setSaving(true);
    setErr("");
    try {
      await client.saveSettings({
        runpod_s3_access_id: s3Id.trim() || undefined,
        runpod_s3_access_secret: s3Secret.trim() || undefined,
        runpod_s3_bucket: s3Bucket.trim() || undefined,
        runpod_s3_datacenter: s3Dc.trim().toLowerCase() || undefined,
      });
      setStep(6);
    } catch (e) {
      setErr(String(e));
    } finally {
      setSaving(false);
    }
  };

  const saveCloud = async () => {
    if (!cloudKey.trim()) return setStep(3);
    setSaving(true);
    setErr("");
    try {
      await client.saveSettings({ comfy_cloud_api_key: cloudKey.trim() });
      setStep(3);
    } catch (e) {
      setErr(String(e));
    } finally {
      setSaving(false);
    }
  };

  const testCloud = async () => {
    setCloudTesting(true);
    setCloudTest(null);
    try {
      const r = await client.testComfyCloud({ api_key: cloudKey.trim() || undefined });
      const b = r.balance;
      const credits = b?.available && b.credits != null ? `${b.credits} credits` : "key valid";
      setCloudTest(r.ok ? `Connected — ${credits}` : (r.error ?? "Connection failed").slice(0, 120));
    } catch (e) {
      setCloudTest(String(e));
    } finally {
      setCloudTesting(false);
    }
  };

  const steps = [
    { icon: Languages, title: "Language" },
    { icon: Key, title: "RunPod API key" },
    { icon: Cloud, title: "Comfy Cloud" },
    { icon: HardDrive, title: "Network volume" },
    { icon: Rocket, title: "Serverless workers" },
    { icon: HardDrive, title: "Output storage (S3)" },
    { icon: HardDrive, title: "Attach volume" },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-border bg-panel p-6 shadow-[var(--shadow-pop)]">
        <div className="mb-4 flex items-center gap-2">
          {steps.map((_, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold ${
                i < step ? "bg-accent/20 text-accent" : i === step ? "bg-accent text-white" : "bg-bg-elev text-faint"
              }`}>{i < step ? <Check size={12} /> : i + 1}</span>
              {i < steps.length - 1 && <span className="h-px w-4 bg-border" />}
            </div>
          ))}
        </div>

        <h2 className="mb-1 text-[15px] font-semibold">Welcome to ForgeHub</h2>
        <p className="mb-4 text-[13px] text-muted">{steps[step].title} — step {step + 1}/{steps.length}</p>

        {step === 1 && (
          <div className="space-y-3">
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="rpa_xxxxxxxxxxxxxxxx"
              className="w-full rounded-lg border border-border bg-bg-elev px-3 py-2 font-mono text-[12px] outline-none focus:border-accent/70"
            />
            <a href={withReferral("https://console.runpod.io/user/credentials?tab=api-key")} target="_blank" rel="noreferrer"
              className="flex items-center gap-1 text-[11px] text-accent hover:underline">
              <ExternalLink size={11} /> Create your key on console.runpod.io
            </a>
            {err && <p className="text-[11px] text-danger">{err}</p>}
            <div className="flex justify-between pt-2">
              <button onClick={() => setStep(2)} className="text-[11px] text-muted hover:text-text">Skip</button>
              <button onClick={saveKey} disabled={saving}
                className="rounded-lg bg-accent px-4 py-2 text-[13px] font-semibold text-white hover:brightness-110 disabled:opacity-50">
                {saving ? "…" : "Next"}
              </button>
            </div>
          </div>
        )}

        {step === 0 && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {LANGUAGES.map((l) => (
                <button key={l.id} onClick={() => setLang(l.id)}
                  className={`rounded-lg border px-3 py-2.5 text-[12px] transition-colors ${
                    lang === l.id ? "border-accent bg-accent/10 text-accent" : "border-border text-muted hover:border-border-strong"
                  }`}>
                  {l.label}
                </button>
              ))}
            </div>
            <div className="flex justify-end pt-2">
              <button onClick={() => setStep(1)} className="rounded-lg bg-accent px-4 py-2 text-[13px] font-semibold text-white hover:brightness-110">Next</button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <p className="text-[13px] text-muted leading-relaxed">
              Optional — run workflows on Comfy's own cloud (cloud.comfy.org) instead of RunPod: no endpoints to deploy, you pay per job in credits. You can also set this later in Settings → Comfy Cloud.
            </p>
            <input
              type="password"
              value={cloudKey}
              onChange={(e) => setCloudKey(e.target.value)}
              placeholder="Comfy Cloud API key"
              className="w-full rounded-lg border border-border bg-bg-elev px-3 py-2 font-mono text-[12px] outline-none focus:border-accent/70"
            />
            <div className="flex items-center gap-3">
              <a href="https://platform.comfy.org" target="_blank" rel="noreferrer"
                className="flex items-center gap-1 text-[11px] text-accent hover:underline">
                <ExternalLink size={11} /> platform.comfy.org → API keys
              </a>
              <button onClick={testCloud} disabled={cloudTesting}
                className="text-[11px] text-muted hover:text-text disabled:opacity-50">
                {cloudTesting ? "…" : "Test connection"}
              </button>
            </div>
            {cloudTest && <p className="text-[11px] text-muted">{cloudTest}</p>}
            {err && <p className="text-[11px] text-danger">{err}</p>}
            <div className="flex justify-between pt-2">
              <button onClick={() => setStep(3)} className="text-[11px] text-muted hover:text-text">Skip</button>
              <button onClick={saveCloud} disabled={saving}
                className="rounded-lg bg-accent px-4 py-2 text-[13px] font-semibold text-white hover:brightness-110 disabled:opacity-50">
                {saving ? "…" : "Next"}
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3">
            <p className="text-[13px] text-muted leading-relaxed">
              Workflows download models to your network volume on first boot. Create one (≥100&nbsp;GB) in the datacenter where you will deploy the endpoints.
            </p>
            <a href={withReferral("https://console.runpod.io/user/storage/create")} target="_blank" rel="noreferrer"
              className="flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2.5 text-[12px] text-accent hover:bg-accent/20">
              <HardDrive size={14} /> console.runpod.io → Create network volume
            </a>
            <div className="flex justify-end pt-2">
              <button onClick={() => setStep(4)} className="rounded-lg bg-accent px-4 py-2 text-[13px] font-semibold text-white hover:brightness-110">Next</button>
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-3">
            <p className="text-[13px] text-muted leading-relaxed">
              Large video outputs are offloaded to the S3-compatible storage on your network volume — without these keys, saving big videos (e.g. MMH3) fails. You can also set them later in Settings → Output storage.
            </p>
            <a href={withReferral("https://console.runpod.io/user/storage")} target="_blank" rel="noreferrer"
              className="flex items-center gap-1 text-[11px] text-accent hover:underline">
              <ExternalLink size={11} /> Create the credential on console.runpod.io → Storage
            </a>
            <input
              type="password"
              value={s3Id}
              onChange={(e) => setS3Id(e.target.value.trim())}
              placeholder="S3 Access ID (user_…)"
              className="w-full rounded-lg border border-border bg-bg-elev px-3 py-2 font-mono text-[12px] outline-none focus:border-accent/70"
            />
            <input
              type="password"
              value={s3Secret}
              onChange={(e) => setS3Secret(e.target.value.trim())}
              placeholder="S3 Access Secret (rps_…)"
              className="w-full rounded-lg border border-border bg-bg-elev px-3 py-2 font-mono text-[12px] outline-none focus:border-accent/70"
            />
            {volumes && volumes.length > 0 && (
              <select
                value={s3Bucket}
                onChange={(e) => {
                  const v = volumes.find((x) => x.id === e.target.value);
                  setS3Bucket(e.target.value);
                  if (v?.dataCenter) setS3Dc(v.dataCenter);
                }}
                className="w-full rounded-lg border border-border bg-bg-elev px-3 py-2 text-[12px] outline-none focus:border-accent/70"
              >
                <option value="">Seleziona il tuo network volume…</option>
                {volumes.map((v) => (
                  <option key={v.id} value={v.id}>{v.name} — {v.size} GB ({v.dataCenter})</option>
                ))}
              </select>
            )}
            <div className="grid grid-cols-2 gap-2">
              <input
                value={s3Bucket}
                onChange={(e) => setS3Bucket(e.target.value.trim())}
                placeholder="Volume ID (tm2zlohk8s)"
                className="w-full rounded-lg border border-border bg-bg-elev px-3 py-2 font-mono text-[12px] outline-none focus:border-accent/70"
              />
              <input
                value={s3Dc}
                onChange={(e) => setS3Dc(e.target.value.trim().toLowerCase())}
                placeholder="Datacenter (us-ne-1)"
                className="w-full rounded-lg border border-border bg-bg-elev px-3 py-2 font-mono text-[12px] outline-none focus:border-accent/70"
              />
            </div>
            {err && <p className="text-[11px] text-danger">{err}</p>}
            <div className="flex justify-between pt-2">
              <button onClick={() => setStep(6)} className="text-[11px] text-muted hover:text-text">Skip</button>
              <button onClick={saveS3} disabled={saving}
                className="rounded-lg bg-accent px-4 py-2 text-[13px] font-semibold text-white hover:brightness-110 disabled:opacity-50">
                {saving ? "…" : "Next"}
              </button>
            </div>
          </div>
        )}

        {step === 6 && (
          <div className="space-y-3">
            <p className="text-[13px] text-muted leading-relaxed">
              One last step — each deployed endpoint needs the volume attached:
            </p>
            <ol className="list-decimal space-y-1.5 pl-4 text-[13px] text-muted leading-relaxed">
              <li>Open the endpoint page → <b className="text-text">Manage → Edit endpoint</b></li>
              <li>Expand <b className="text-text">Advanced → Network volumes</b></li>
              <li>Select your volume (mounted to <code className="text-[10px]">/runpod-volume</code>) and save</li>
            </ol>
            <div className="space-y-2">
              <img src="./wizard/storage-1.png" alt="Manage → Edit endpoint" className="rounded-lg border border-border" />
              <img src="./wizard/storage-2.png" alt="Advanced → Network volumes" className="rounded-lg border border-border" />
            </div>
            <button onClick={onDone}
              className="mt-2 w-full rounded-lg bg-accent px-4 py-2.5 text-[13px] font-semibold text-white hover:brightness-110">
              Done — start creating
            </button>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-2.5">
            <p className="text-[13px] text-muted leading-relaxed">
              Deploy the workers you need from the RunPod Hub — ForgeHub resolves each workflow to an endpoint by name (or just use the Public Endpoints, no deploy needed).
            </p>
            {WORKERS.map((w) => {
              const live = liveEndpoints?.some((e) => e.toLowerCase().includes(w.name.toLowerCase()));
              return (
                <a key={w.name} href={withReferral(w.url)} target="_blank" rel="noreferrer"
                  className="flex items-center justify-between rounded-lg border border-border bg-bg-elev/50 px-3 py-2.5 transition-colors hover:border-accent/50">
                  <span>
                    <span className="flex items-center gap-1.5 text-[13px] font-medium">
                      {w.name}
                      {live === true && <Check size={12} className="text-success" />}
                      {live === false && <AlertTriangle size={11} className="text-warning" />}
                    </span>
                    <span className="block text-[11px] text-muted">
                      {live === true ? "endpoint attivo" : live === false ? "non deployato — tocca per aprire il Hub" : w.desc}
                    </span>
                  </span>
                  <ChevronRight size={14} className="text-accent" />
                </a>
              );
            })}
            <div className="flex justify-end pt-2">
              <button onClick={() => setStep(5)} className="rounded-lg bg-accent px-4 py-2 text-[13px] font-semibold text-white hover:brightness-110">Next</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
