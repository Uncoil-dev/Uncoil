"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/../convex/_generated/api";
import type { Id } from "@/../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EvaluationLab } from "@/components/dashboard/evaluation-lab";
import { HostedAiNotice } from "@/components/dashboard/hosted-ai-switch";
import { RoleNote, useProjectAccess } from "@/components/dashboard/project-access";
import { useAiAnswers } from "@/hooks/use-hosted-ai";

const tabs = [
  ["Overview", ""], ["Evaluators", "/evaluators"], ["Datasets", "/datasets"], ["Runs", "/runs"], ["Review", "/review"], ["Monitors", "/monitors"], ["Settings", "/settings"],
] as const;

export function EvaluationEngineDashboard({ projectId, section = "overview" }: { projectId: string; section?: string }) {
  const { canChange, known } = useProjectAccess(projectId);
  const aiAnswers = useAiAnswers(projectId, "judges");
  const overview = useQuery(api.evaluationEngine.overview, projectId ? { projectId: projectId as never } : "skip");
  const evaluators = useQuery(api.evaluators.list, projectId ? { projectId: projectId as never } : "skip");
  const datasets = useQuery(api.evaluation.listDatasets, projectId ? { projectId: projectId as never } : "skip");
  const prompts = useQuery(api.prompts.list, projectId ? { projectId: projectId as never } : "skip");
  const createEvaluator = useMutation(api.evaluationEngine.createEvaluator);
  const createSuite = useMutation(api.evaluationEngine.createSuite);
  const createJob = useMutation(api.evaluationEngine.createJob);
  const createMonitor = useMutation(api.evaluationEngine.createMonitor);
    const monitors = useQuery(api.evaluationEngine.listMonitors, projectId ? { projectId: projectId as never } : "skip");
    const latestGateJob = overview?.recentJobs.find((job) => job.suiteId);
    const latestGate = useQuery(api.evaluationEngine.suiteGate, latestGateJob?.suiteId ? { projectId: projectId as never, suiteId: latestGateJob.suiteId, jobId: latestGateJob._id } : "skip");
  const setMonitorActive = useMutation(api.evaluationEngine.setMonitorActive);
  const promotePromptVersion = useMutation(api.evaluationEngine.promotePromptVersionIfGatePassed);
  const [message, setMessage] = useState("");
  const [launchMessage, setLaunchMessage] = useState("");
  const [name, setName] = useState("");
  const [criteria, setCriteria] = useState("not_empty");
  const [type, setType] = useState<"code" | "llm_judge">("code");
  const [scoreType, setScoreType] = useState<"boolean" | "numeric" | "categorical" | "text">("boolean");
  const [template, setTemplate] = useState<"groundedness" | "toxicity" | "pii" | "jailbreak" | "prompt_injection" | "policy" | "">("");
  const [prompt, setPrompt] = useState("");
  const [selectedDataset, setSelectedDataset] = useState("");
  const [suiteName, setSuiteName] = useState("");
  const [suiteId, setSuiteId] = useState<string>("");
  const [minScore, setMinScore] = useState("0.8");
  const [maxRegressionRate, setMaxRegressionRate] = useState("0.05");
  const [selectedPromptVersionId, setSelectedPromptVersionId] = useState("");
  const [promotionEnvironment, setPromotionEnvironment] = useState<"development" | "staging" | "production">("production");
  const [monitorName, setMonitorName] = useState("");
  const [monitorScoreName, setMonitorScoreName] = useState("policy_compliance");
  const [monitorThreshold, setMonitorThreshold] = useState("0.05");
  const [monitorRecoveryThreshold, setMonitorRecoveryThreshold] = useState("0.03");
  const [monitorAggregation, setMonitorAggregation] = useState<"failure_rate" | "average" | "count" | "categorical_rate">("failure_rate");
  const [monitorGroupBy, setMonitorGroupBy] = useState<"" | "model" | "prompt_version" | "environment" | "tag">("");
  const [runPrompt, setRunPrompt] = useState("");
  const [runModel, setRunModel] = useState("gpt-6-luna");

  async function addEvaluator() {
    try {
      await createEvaluator({ projectId: projectId as never, name, criteria, type, target: "trace", scoreType, prompt: prompt || undefined, rule: type === "code" ? criteria : undefined, model: type === "llm_judge" ? "gpt-6-luna" : undefined, template: template || undefined, sampleRate: 1, enabledOnline: true });
      setName(""); setPrompt(""); setTemplate(""); setMessage("Evaluator version 1 is ready for live traffic.");
    } catch (error) { setMessage(errorMessage(error, "Evaluator could not be created.")); }
  }

  async function addSuite() {
    if (!selectedDataset || !evaluators?.length) return;
    try {
      const created = await createSuite({ projectId: projectId as never, name: suiteName, datasetId: selectedDataset as never, evaluatorIds: evaluators.filter((evaluator) => evaluator.active).map((evaluator) => evaluator._id), minScore: Number(minScore), maxRegressionRate: Number(maxRegressionRate) });
      setSuiteId(created); setSuiteName(""); setLaunchMessage("Regression suite created.");
    } catch (error) { setLaunchMessage(errorMessage(error, "Suite could not be created.")); }
  }

  async function startJob() {
    try { const jobId = await createJob({ projectId: projectId as never, suiteId: suiteId ? suiteId as never : undefined, mode: "offline", prompt: runPrompt, model: runModel, promptVersionId: selectedPromptVersionId ? selectedPromptVersionId as never : undefined, itemCount: datasets?.find((dataset) => dataset._id === selectedDataset)?.items.length ?? 0 }); setLaunchMessage("Evaluation run started."); const response = await fetch("/api/evaluation/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId, jobId }) }); if (!response.ok) { const data = await response.json().catch(() => ({})) as { error?: string }; setLaunchMessage(data.error || "Evaluation run failed."); } else setLaunchMessage("Evaluation run completed and scores are attached to the dataset items."); }
    catch (error) { setLaunchMessage(errorMessage(error, "Evaluation run could not be queued.")); }
  }

  async function promoteLatest() {
    if (!latestGateJob?.suiteId || !latestGateJob.promptVersionId) return;
    try { await promotePromptVersion({ projectId: projectId as never, suiteId: latestGateJob.suiteId, jobId: latestGateJob._id, promptVersionId: latestGateJob.promptVersionId, environment: promotionEnvironment }); setMessage(`Prompt version promoted to ${promotionEnvironment}.`); }
    catch (error) { setMessage(errorMessage(error, "Promotion blocked by the release gate.")); }
  }

  async function toggleMonitor(monitorId: Id<"evaluationMonitors">, active: boolean) {
    try { await setMonitorActive({ projectId: projectId as never, monitorId, active }); setMessage(active ? "Monitor enabled." : "Monitor disabled."); }
    catch (error) { setMessage(errorMessage(error, "Monitor could not be updated.")); }
  }

  async function addMonitor() {
    try { await createMonitor({ projectId: projectId as never, name: monitorName, scoreName: monitorScoreName, aggregation: monitorAggregation, threshold: Number(monitorThreshold), recoveryThreshold: Number(monitorRecoveryThreshold), windowMinutes: 15, minSamples: 20, severity: "critical", groupBy: monitorGroupBy || undefined }); setMonitorName(""); setMessage("Monitor enabled. Alerts will use the existing notification pipeline."); }
    catch (error) { setMessage(errorMessage(error, "Monitor could not be created.")); }
  }

  const base = `/dashboard/${projectId}/evaluation`;
  return <div className="space-y-6">
    {canChange && latestGateJob?.promptVersionId ? <div className="flex justify-end"><Button size="sm" onClick={() => void promoteLatest()} disabled={!latestGate?.passed}>Promote latest candidate</Button></div> : null}
    <div className="flex flex-wrap gap-2 border-b border-black/15 pb-3">{tabs.map(([label, href]) => <Link key={label} href={base + href} className={section === (href.slice(1) || "overview") ? "border border-black bg-black px-3 py-2 font-mono text-[10px] uppercase tracking-widest text-white" : "border border-black/15 px-3 py-2 font-mono text-[10px] uppercase tracking-widest text-black/55 hover:border-black/30 hover:text-black"}>{label}</Link>)}</div>
    {known && !canChange && section !== "datasets" ? <RoleNote need="change" /> : null}
    {message ? <div className="border border-black/20 bg-black/5 p-3 font-mono text-xs text-black/70">{message}</div> : null}
    {canChange && section === "monitors" ? <section className="border border-black/15 bg-white p-5"><p className="font-mono text-[10px] uppercase tracking-widest text-black/55">Monitor configuration</p><div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4"><Input aria-label="Monitor name" value={monitorName} onChange={(event) => setMonitorName(event.target.value)} placeholder="Monitor name" /><Input aria-label="Score name" value={monitorScoreName} onChange={(event) => setMonitorScoreName(event.target.value)} placeholder="Score name" /><select aria-label="Aggregation" value={monitorAggregation} onChange={(event) => setMonitorAggregation(event.target.value as typeof monitorAggregation)} className="border border-black/15 bg-white p-3 text-sm text-black/70"><option value="failure_rate">Failure rate</option><option value="average">Numeric average</option><option value="count">Failure count</option><option value="categorical_rate">Categorical rate</option></select><select aria-label="Group by" value={monitorGroupBy} onChange={(event) => setMonitorGroupBy(event.target.value as typeof monitorGroupBy)} className="border border-black/15 bg-white p-3 text-sm text-black/70"><option value="">All scores together</option><option value="environment">Environment</option><option value="model">Model</option><option value="prompt_version">Prompt version</option><option value="tag">Tag</option></select><Input aria-label="Breach threshold" value={monitorThreshold} onChange={(event) => setMonitorThreshold(event.target.value)} placeholder="Breach threshold" type="number" step="0.01" /><Input aria-label="Recovery threshold" value={monitorRecoveryThreshold} onChange={(event) => setMonitorRecoveryThreshold(event.target.value)} placeholder="Recovery threshold" type="number" step="0.01" /><Button onClick={addMonitor} disabled={!monitorName.trim() || !monitorScoreName.trim()}>Enable monitor</Button></div></section> : null}
    {section === "datasets" ? <EvaluationLab projectId={projectId} /> : section === "runs" ? <>
        <section className="border border-black/15 bg-white p-5"><p className="font-mono text-[10px] uppercase tracking-widest text-black/55">Evaluation runs</p><h2 className="mt-2 text-xl text-black">Offline and online jobs</h2><p className="mt-2 text-sm text-black/55">Queue regression work from a dataset, then follow completion and failures here.</p><div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">{overview?.recentJobs.map((job) => <div key={job._id} className="border border-black/15 p-4"><div className="flex items-center justify-between"><span className="text-sm text-black">{job.mode} evaluation</span><span className="font-mono text-[10px] uppercase text-black/55">{job.status}</span></div><p className="mt-3 font-mono text-xs text-black/60">{job.completedCount}/{job.itemCount} items · {job.failedCount} failed</p><p className="mt-2 font-mono text-[10px] text-black/55">{new Date(job.createdAt).toLocaleString()}</p></div>)}</div>{overview?.recentJobs.length === 0 ? <p className="mt-5 text-sm text-black/55">No jobs yet.{canChange ? " Create a dataset and queue a run from the overview." : ""}</p> : null}{latestGate ? <div className="mt-5 border border-black/15 p-4"><div className="flex items-center justify-between"><p className="font-mono text-[10px] uppercase tracking-widest text-black/55">Latest release gate</p><span className={latestGate.passed ? "text-xs text-black" : "text-xs text-red-600"}>{latestGate.passed ? "PASS" : "BLOCKED"}</span></div><p className="mt-2 text-sm text-black/60">{latestGate.sampleCount} samples · {Math.round(latestGate.passRate * 100)}% pass · {latestGate.failures.join("; ") || "Within configured thresholds."}</p>{canChange && latestGateJob?.promptVersionId ? <div className="mt-3 flex flex-wrap gap-2"><select aria-label="Promotion environment" value={promotionEnvironment} onChange={(event) => setPromotionEnvironment(event.target.value as typeof promotionEnvironment)} className="border border-black/15 bg-white px-3 py-2 font-mono text-[10px] uppercase text-black/70"><option value="development">Development</option><option value="staging">Staging</option><option value="production">Production</option></select><Button size="sm" onClick={() => void promoteLatest()} disabled={!latestGate.passed}>Promote candidate</Button></div> : null}</div> : null}</section>
      {canChange ? <section className="border border-black/15 bg-white p-5"><h2 className="text-lg text-black">Queue a preview job</h2><p className="mt-1 text-sm text-black/55">Use the overview to configure a suite and start an offline regression run.</p><Link href={base} className="mt-4 inline-block border border-black px-4 py-2 font-mono text-[10px] uppercase tracking-widest text-black">Open launchpad</Link></section> : null}
    </> : section === "monitors" ? <>
      <section className="border border-black/15 bg-white p-5"><p className="font-mono text-[10px] uppercase tracking-widest text-black/55">Quality monitors</p><h2 className="mt-2 text-xl text-black">Alert on evaluation drift</h2>{canChange ? <div className="mt-4 flex flex-col gap-3 md:flex-row"><Input aria-label="Monitor name" value={monitorName} onChange={(event) => setMonitorName(event.target.value)} placeholder="policy-failures" /><Button onClick={addMonitor} disabled={!monitorName.trim()}>Enable monitor</Button></div> : null}</section>
      <section className="border border-black/15 bg-white p-5"><div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{monitors?.map((monitor) => <div key={monitor._id} className="border border-black/15 p-4"><div className="flex items-center justify-between"><span className="text-sm text-black">{monitor.name}</span>{canChange ? <Button size="sm" variant="outline" onClick={() => void toggleMonitor(monitor._id, !monitor.active)}>{monitor.active ? "Disable" : "Enable"}</Button> : <span className="font-mono text-[10px] uppercase text-black/55">{monitor.active ? "On" : "Off"}</span>}</div><p className="mt-3 font-mono text-xs text-black/60">{monitor.aggregation} · threshold {monitor.threshold}</p><p className="mt-2 font-mono text-[10px] uppercase text-black/55">{monitor.windowMinutes} min window · {monitor.minSamples} samples minimum{monitor.groupBy ? ` · per ${monitor.groupBy.replace("_", " ")}` : ""}</p></div>)}</div>{monitors?.length === 0 ? <p className="text-sm text-black/55">No monitors configured yet.</p> : null}</section>
    </> : section === "settings" ? <>
      <section className="border border-black/15 bg-white p-5"><p className="font-mono text-[10px] uppercase tracking-widest text-black/55">Evaluation settings</p><h2 className="mt-2 text-xl text-black">Configure the quality loop</h2><div className="mt-5 grid gap-3 md:grid-cols-3"><div className="border border-black/15 p-4"><p className="font-mono text-[10px] uppercase text-black/55">Active evaluators</p><p className="mt-2 font-mono text-2xl text-black">{overview?.activeEvaluatorCount ?? "—"}</p></div><div className="border border-black/15 p-4"><p className="font-mono text-[10px] uppercase text-black/55">Regression suites</p><p className="mt-2 font-mono text-2xl text-black">{overview?.suiteCount ?? "—"}</p></div><div className="border border-black/15 p-4"><p className="font-mono text-[10px] uppercase text-black/55">Online monitors</p><p className="mt-2 font-mono text-2xl text-black">{overview?.monitorCount ?? "—"}</p></div></div><p className="mt-5 text-sm leading-6 text-black/55">Evaluator sampling, provider credentials, retention, and reviewer permissions inherit the project settings and runtime policy. This keeps quality checks aligned with the same access controls as trace data.</p><Link href={`/dashboard/${projectId}/settings`} className="mt-5 inline-block border border-black/25 px-4 py-2 font-mono text-[10px] uppercase tracking-widest text-black/70">Open project settings</Link></section>
    </> : <>
      <div className="grid gap-px border border-black/15 bg-black/10 md:grid-cols-4">{[["Active evaluators", overview?.activeEvaluatorCount ?? "—"], ["Results recorded", overview?.resultCount ?? "—"], ["Pass rate", overview?.passRate === null || overview?.passRate === undefined ? "—" : `${Math.round(overview.passRate * 100)}%`], ["Queued reviews", overview?.reviewCount ?? "—"]].map(([label, value]) => <div key={label} className="bg-[#f3f2ed] p-5"><p className="font-mono text-[10px] uppercase tracking-widest text-black/55">{label}</p><p className="mt-3 font-mono text-2xl text-black">{value}</p></div>)}</div>
      <div className="grid gap-6 xl:grid-cols-3">
        <section className="border border-black/15 bg-white p-5 xl:col-span-2"><p className="font-mono text-[10px] uppercase tracking-widest text-black/55">Quality loop</p><h2 className="mt-2 text-xl text-black">Capture → evaluate → improve</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-black/55">Every score stays attached to the trace that produced it. Use deterministic checks for fast signals, judges for nuanced quality, and human review to grow your regression set.</p><div className="mt-6 grid gap-3 md:grid-cols-3">{[["01", "Live traffic", "Score traces and spans as they arrive."], ["02", "Regression", "Run a prompt or model against a dataset."], ["03", "Monitors", "Alert when quality crosses a threshold."]].map(([number, title, body]) => <div key={number} className="border border-black/15 p-4"><span className="font-mono text-[10px] text-black/55">{number}</span><h3 className="mt-5 text-sm text-black">{title}</h3><p className="mt-2 text-xs leading-5 text-black/55">{body}</p></div>)}</div></section>
        <section className="border border-black/15 bg-white p-5"><p className="font-mono text-[10px] uppercase tracking-widest text-black/55">Recent jobs</p><div className="mt-4 space-y-2">{overview?.recentJobs.map((job) => <div key={job._id} className="border border-black/15 p-3"><div className="flex justify-between text-sm text-black"><span>{job.mode} evaluation</span><span className="font-mono text-[10px] uppercase text-black/55">{job.status}</span></div><p className="mt-2 font-mono text-[10px] text-black/55">{job.completedCount}/{job.itemCount} items</p></div>)}{overview?.recentJobs.length === 0 ? <p className="text-sm text-black/55">No evaluation jobs yet.</p> : null}</div></section>
      </div>
      {canChange ? <><div className="grid gap-6 xl:grid-cols-3">
        <section className="border border-black/15 bg-white p-5 xl:col-span-2"><p className="font-mono text-[10px] uppercase tracking-widest text-black/55">Create an evaluator</p><h2 className="mt-2 text-lg text-black">Make quality executable</h2><div className="mt-4 grid gap-3 md:grid-cols-2"><Input aria-label="Evaluator name" value={name} onChange={(event) => setName(event.target.value)} placeholder="policy-compliance" /><select aria-label="Evaluator type" value={type} onChange={(event) => setType(event.target.value as "code" | "llm_judge")} className="border border-black/15 bg-white p-3 text-sm text-black/70"><option value="code">Code / rule</option><option value="llm_judge">LLM judge / guardrail</option></select><select aria-label="Score type" value={scoreType} onChange={(event) => setScoreType(event.target.value as typeof scoreType)} className="border border-black/15 bg-white p-3 text-sm text-black/70"><option value="boolean">Boolean</option><option value="numeric">Numeric</option><option value="categorical">Categorical</option><option value="text">Text explanation</option></select><select aria-label="Built-in detector template" value={template} onChange={(event) => setTemplate(event.target.value as typeof template)} className="border border-black/15 bg-white p-3 text-sm text-black/70"><option value="">No built-in detector</option><option value="groundedness">Groundedness</option><option value="toxicity">Toxicity</option><option value="pii">PII leakage</option><option value="jailbreak">Jailbreak</option><option value="prompt_injection">Prompt injection</option><option value="policy">Policy compliance</option></select><Input aria-label="Criteria" value={criteria} onChange={(event) => setCriteria(event.target.value)} placeholder="not_empty, exact_match, regex:/.../" /></div>{type === "llm_judge" || template ? <textarea aria-label="Judge prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder={template ? "Optional override for the built-in detector prompt" : "Judge prompt / rubric"} className="mt-3 min-h-24 w-full border border-black/15 bg-white p-3 text-sm text-black/80" /> : <p className="mt-3 font-mono text-[10px] text-black/55">Built-in rules: not_empty · exact_match · contains:text · regex:/pattern/ · json_valid</p>}<Button onClick={addEvaluator} disabled={!name.trim() || !criteria.trim()} className="mt-4">Save evaluator</Button></section>
        <section className="border border-black/15 bg-white p-5"><p className="font-mono text-[10px] uppercase tracking-widest text-black/55">Regression launchpad</p><h2 className="mt-2 text-lg text-black">Run against a dataset</h2><select aria-label="Dataset" value={selectedDataset} onChange={(event) => setSelectedDataset(event.target.value)} className="mt-4 w-full border border-black/15 bg-white p-3 text-sm text-black/70"><option value="">Choose dataset</option>{datasets?.map((dataset) => <option key={dataset._id} value={dataset._id}>{dataset.name} · {dataset.items.length} items</option>)}</select><Input aria-label="Suite name" value={suiteName} onChange={(event) => setSuiteName(event.target.value)} placeholder="support-regression" className="mt-3" /><Input aria-label="Minimum score" value={minScore} onChange={(event) => setMinScore(event.target.value)} placeholder="Minimum score (0–1)" className="mt-3" /><Input aria-label="Maximum regression rate" value={maxRegressionRate} onChange={(event) => setMaxRegressionRate(event.target.value)} placeholder="Maximum regression rate (0–1)" className="mt-3" /><select aria-label="Prompt version" value={selectedPromptVersionId} onChange={(event) => setSelectedPromptVersionId(event.target.value)} className="mt-3 w-full border border-black/15 bg-white p-3 text-sm text-black/70"><option value="">Manual prompt/model</option>{prompts?.flatMap((prompt) => prompt.versions.map((version) => <option key={version._id} value={version._id}>{prompt.name} v{version.version ?? 1} · {version.labels.join(", ")}</option>))}</select><Input aria-label="Candidate prompt" value={runPrompt} onChange={(event) => setRunPrompt(event.target.value)} placeholder="Prompt for candidate regression" className="mt-3" /><Input aria-label="Model" value={runModel} onChange={(event) => setRunModel(event.target.value)} placeholder="Model" className="mt-3" /><div className="mt-3 flex gap-2"><Button variant="outline" onClick={addSuite} disabled={!selectedDataset || !suiteName.trim() || !evaluators?.length}>Create suite</Button><Button onClick={startJob} disabled={!aiAnswers || !selectedDataset || !runPrompt.trim()}>Queue run</Button></div><div className="mt-3 empty:hidden"><HostedAiNotice projectId={projectId} judges /></div><div role="status">{launchMessage ? <div className="mt-3 border border-black/20 bg-black/5 p-3 font-mono text-xs text-black/70">{launchMessage}</div> : null}</div></section>
      </div>
      <section className="border border-black/15 bg-white p-5"><p className="font-mono text-[10px] uppercase tracking-widest text-black/55">Eval-as-monitor</p><div className="mt-2 flex flex-col justify-between gap-4 md:flex-row md:items-end"><div><h2 className="text-lg text-black">Turn quality drift into an alert</h2><p className="mt-1 text-sm text-black/55">Start with a policy failure-rate monitor at 5% over 15 minutes.</p></div><div className="flex gap-2"><Input aria-label="Monitor name" value={monitorName} onChange={(event) => setMonitorName(event.target.value)} placeholder="policy-failures" /><Button variant="outline" onClick={addMonitor} disabled={!monitorName.trim()}>Enable monitor</Button></div></div></section></> : null}
    </>}
  </div>;
}

/** The text to show for a failed action: the error's own message, or the fallback when it has none. */
export function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}
