"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { buildCarPayloads, type PickedCar } from "@/lib/pure";

type Opt = { codigo: string; nome: string };
type ModelOpt = Opt & { yearCode: string; yearName: string };
type Analyzed = { brand: string; model: string; year: number };
type Picked = PickedCar;
type Step = { key: string; label: string; status: string; detail?: string };
type StreamEvent =
  | { type: "step"; step: string; status: string; detail?: string; carIndex: number }
  | { type: "queued"; carIndex: number; queueId: number; scheduledAt: string }
  | { type: "done"; analysisIds: number[]; queuedIds: number[] }
  | { type: "error"; message: string; carIndex?: number };

const MAX_CARS = 3;
const YEARS = Array.from({ length: 47 }, (_, i) => String(new Date().getFullYear() - i));

const STEP_LABEL: Record<string, string> = {
  fipe: "FIPE · referência",
  busca: "BUSCA · fontes reais",
  gemini: "GEMINI · estrutura",
  groq: "GROQ · revisão",
};

const MARK: Record<string, string> = {
  start: "…",
  ok: "✓",
  warn: "!",
  fail: "✕",
};

const key = (brand: string, model: string) =>
  `${brand}|${model}`.toLocaleLowerCase("pt-BR").trim();

export function NewAnalysis({ analyzed = [] }: { analyzed?: Analyzed[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [brands, setBrands] = useState<Opt[] | null>(null);
  const [models, setModels] = useState<ModelOpt[]>([]);
  const [brand, setBrand] = useState("");
  const [modelCode, setModelCode] = useState("");
  const [modelText, setModelText] = useState("");
  const [year, setYear] = useState("");
  const [picked, setPicked] = useState<Picked[]>([]);
  const [budget, setBudget] = useState("80000");
  const [steps, setSteps] = useState<Step[]>([]);
  const [scheduled, setScheduled] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setBrand("");
    setModels([]);
    setModelCode("");
    setModelText("");
    setYear("");
    setPicked([]);
    setBudget("80000");
    setSteps([]);
    setScheduled(0);
    setError(null);
  }

  useEffect(() => {
    if (!open || brands) return;
    fetch("/api/fipe?kind=brands")
      .then((r) => r.json())
      .then(setBrands)
      .catch(() => setError("FIPE indisponível agora"));
  }, [open, brands]);

  const brandOpt = brands?.find((b) => b.codigo === brand);
  const available = models.filter(
    (m) =>
      !picked.some(
        (p) => p.modelCode === m.codigo && p.yearCode.split("-")[0] === year,
      ) &&
      !analyzed.some(
        (a) => key(a.brand, a.model) === key(brandOpt?.nome ?? "", m.nome) && a.year === Number(year),
      ),
  );

  function pickBrand(code: string) {
    setBrand(code);
    setModels([]);
    setModelCode("");
    setModelText("");
    setYear("");
  }

  // Modelo vem por último: só aparecem versões que existem no ano escolhido.
  useEffect(() => {
    if (!open || !brand || !year || modelText.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(
        `/api/fipe?kind=models-by-year&brand=${brand}&year=${year}&q=${encodeURIComponent(modelText)}`,
        { signal: controller.signal },
      )
        .then((r) => {
          if (!r.ok) throw new Error("FIPE indisponível agora");
          return r.json();
        })
        .then((data: ModelOpt[]) => {
          setModels(Array.isArray(data) ? data : []);
          setError(null);
        })
        .catch((err: Error) => {
          setModels([]);
          if (err.name !== "AbortError") setError("FIPE indisponível agora; tente de novo");
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, brand, year, modelText]);

  function addCar() {
    const modelOpt = available.find((m) => m.nome === modelText.trim());
    if (!brandOpt || !modelOpt || !year) {
      setError("Escolha marca, ano e um modelo da lista");
      return;
    }
    if (picked.length >= MAX_CARS) {
      setError(`Máximo de ${MAX_CARS} carros por lote`);
      return;
    }
    setPicked([
      ...picked,
      {
        brandCode: brandOpt.codigo,
        brandName: brandOpt.nome,
        modelCode: modelOpt.codigo,
        modelName: modelOpt.nome,
        yearCode: modelOpt.yearCode,
        yearName: modelOpt.yearName,
      },
    ]);
    setModelCode("");
    setModelText("");
    setModels([]);
    setError(null);
  }

  async function start() {
    if (!picked.length) return;
    const jobs = buildCarPayloads(picked);

    setBusy(true);
    setError(null);
    setSteps([]);
    setScheduled(0);

    try {
      const res = await fetch("/api/analyses", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cars: jobs,
          budget: Number(budget) || 0,
        }),
      });

      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? `Erro HTTP ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finished = false;

      while (!finished) {
        const { value, done } = await reader.read();
        finished = done;
        if (value) buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line) as StreamEvent;
          if (event.type === "step") {
            const n = event.carIndex + 1;
            setSteps((prev) => [
              ...prev.filter((s) => s.key !== `${n}:${event.step}`),
              {
                key: `${n}:${event.step}`,
                label: `${n} · ${STEP_LABEL[event.step] ?? event.step}`,
                status: event.status,
                detail: event.detail,
              },
            ]);
          }
          if (event.type === "queued") {
            setScheduled((n) => n + 1);
          }
          if (event.type === "error") {
            const n = event.carIndex == null ? "" : `${event.carIndex + 1} · `;
            throw new Error(`${n}${event.message}`);
          }
          if (event.type === "done") {
            reset();
            if (event.queuedIds.length) {
              router.refresh();
              router.push("/acompanhamento");
            } else if (event.analysisIds.length === 1) {
              router.push(`/analise/${event.analysisIds[0]}`);
            } else {
              router.refresh();
              router.push("/");
            }
            return;
          }
        }
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="my-8 border border-ink bg-[#fbf9f4]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
      >
        <span className="flex items-baseline gap-3">
          <span className="font-display text-2xl uppercase leading-none">Nova análise</span>
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2">
            escolha até {MAX_CARS} carros · define o orçamento
          </span>
        </span>
        <span className="font-mono text-xl leading-none">{open ? "−" : "+"}</span>
      </button>

      {open && (
        <div className="border-t border-rule px-5 py-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2">
                marca
              </span>
              <select className="field" value={brand} onChange={(e) => void pickBrand(e.target.value)}>
                <option value="">—</option>
                {brands?.map((b) => (
                  <option key={b.codigo} value={b.codigo}>
                    {b.nome}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2">
                ano
              </span>
              <select
                className="field"
                value={year}
                disabled={!brand}
                onChange={(e) => {
                  setYear(e.target.value);
                  setModels([]);
                  setModelCode("");
                  setModelText("");
                }}
              >
                <option value="">—</option>
                {YEARS.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2">
                orçamento (R$)
              </span>
              <input
                className="field"
                type="number"
                min={5000}
                step={1000}
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
              />
            </label>

            <label className="block">
              <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2">
                modelo
              </span>
              <input
                className="field"
                list="carai-modelos"
                autoComplete="off"
                value={modelText}
                disabled={!brand || !year}
                placeholder={
                  !brand || !year ? "escolha marca e ano" : "digite 2 letras do modelo…"
                }
                onChange={(e) => {
                  const text = e.target.value;
                  setModelText(text);
                  setModelCode(available.find((m) => m.nome === text)?.codigo ?? "");
                  if (text.trim().length < 2) setModels([]);
                }}
              />
              <datalist id="carai-modelos">
                {available.map((m) => (
                  <option key={`${m.codigo}-${m.yearCode}`} value={m.nome} />
                ))}
              </datalist>
            </label>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" className="btn" disabled={!modelCode || !year} onClick={addCar}>
              adicionar à lista
            </button>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-2">
              já analisados não aparecem · {picked.length}/{MAX_CARS} na lista
            </p>
          </div>

          {picked.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-2">
              {picked.map((p, i) => (
                <li key={`${p.modelCode}-${p.yearCode}`}>
                  <button
                    type="button"
                    onClick={() => setPicked(picked.filter((_, j) => j !== i))}
                    className="border border-ink/60 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.08em] hover:border-accent hover:text-accent"
                    title="remover da lista"
                  >
                    {i + 1} · {p.modelName} · {p.yearCode.split("-")[0]} ✕
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-rule pt-4">
            <button
              type="button"
              className="btn"
              disabled={busy || !picked.length}
              onClick={() => void start()}
            >
              {busy ? "analisando…" : `rodar ${picked.length > 1 ? `${picked.length} análises` : "análise"}`}
            </button>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-2">
              1 carro por análise · chave dedicada por provedor
            </p>
          </div>

          {steps.length > 0 && (
            <ul className="mt-5 space-y-1 border-t border-rule pt-4 font-mono text-[11px]">
              {steps.map((s) => (
                <li key={s.key} className="flex flex-wrap items-baseline gap-2">
                  <span
                    className={
                      s.status === "ok"
                        ? "text-verify"
                        : s.status === "warn"
                          ? "text-warn"
                          : s.status === "fail"
                            ? "text-accent"
                            : "text-ink-2"
                    }
                  >
                    {MARK[s.status] ?? "·"}
                  </span>
                  <span className="uppercase tracking-[0.12em]">{s.label}</span>
                  {s.detail && <span className="text-ink-2">{s.detail}</span>}
                </li>
              ))}
            </ul>
          )}

          {scheduled > 0 && (
            <p className="mt-4 border-l-2 border-warn pl-3 font-mono text-[11px] text-warn">
              {scheduled} análise(s) agendada(s) — a busca continua sozinha em até 10 min.{" "}
              <Link className="underline" href="/acompanhamento">
                acompanhar na fila
              </Link>
            </p>
          )}

          {error && (
            <p className="mt-4 border-l-2 border-accent pl-3 font-mono text-[11px] text-accent">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
