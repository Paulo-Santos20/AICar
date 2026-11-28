"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type Opt = { codigo: string; nome: string };
type Step = { step: string; status: string; detail?: string };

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

export function NewAnalysis() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [brands, setBrands] = useState<Opt[] | null>(null);
  const [models, setModels] = useState<Opt[]>([]);
  const [years, setYears] = useState<Opt[]>([]);
  const [brand, setBrand] = useState("");
  const [model, setModel] = useState("");
  const [modelText, setModelText] = useState("");
  const [year, setYear] = useState("");
  const [budget, setBudget] = useState("80000");
  const [steps, setSteps] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || brands) return;
    fetch("/api/fipe?kind=brands")
      .then((r) => r.json())
      .then(setBrands)
      .catch(() => setError("FIPE indisponível agora"));
  }, [open, brands]);

  async function pickBrand(code: string) {
    setBrand(code);
    setModels([]);
    setYears([]);
    setModel("");
    setModelText("");
    setYear("");
    if (!code) return;
    try {
      const data = await fetch(`/api/fipe?kind=models&brand=${code}`).then((r) => r.json());
      setModels(data);
    } catch {
      setError("Não consegui carregar os modelos");
    }
  }

  /** Só carrega os anos quando o texto bate exatamente com um modelo da FIPE. */
  async function resolveModel(text: string) {
    const found = models.find((m) => m.nome === text);
    setModel(found?.codigo ?? "");
    setYears([]);
    setYear("");
    if (!found || !brand) return;
    try {
      const data = await fetch(`/api/fipe?kind=years&brand=${brand}&model=${found.codigo}`).then(
        (r) => r.json(),
      );
      setYears(data);
    } catch {
      setError("Não consegui carregar os anos");
    }
  }

  async function start() {
    const brandOpt = brands?.find((b) => b.codigo === brand);
    const typed = modelText.trim().toLocaleLowerCase("pt-BR");
    // Aceita o valor escolhido na lista ou o nome digitado por completo.
    const modelOpt = models.find(
      (m) => m.codigo === model || m.nome.toLocaleLowerCase("pt-BR") === typed,
    );
    const yearOpt = years.find((y) => y.codigo === year);
    if (!brandOpt || !modelOpt || !yearOpt) {
      setError("Escolha marca, um modelo da lista e ano");
      return;
    }
    const yearNum = year === "32000" ? new Date().getFullYear() : Number(year.split("-")[0]);
    const fuel = yearOpt.nome.replace(/^\d{4}\s*/, "").trim() || null;

    setBusy(true);
    setError(null);
    setSteps([]);

    try {
      const res = await fetch("/api/analyses", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          car: {
            brand: brandOpt.nome,
            model: modelOpt.nome,
            year: yearNum,
            version: modelOpt.nome,
            fuel,
            fipeCode: null,
          },
          fipe: { brand, model, year },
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
          const event = JSON.parse(line) as
            | { type: "step"; step: string; status: string; detail?: string }
            | { type: "done"; analysisId: number }
            | { type: "error"; message: string };
          if (event.type === "step") {
            setSteps((prev) => [
              ...prev.filter((s) => s.step !== event.step),
              { step: event.step, status: event.status, detail: event.detail },
            ]);
          }
          if (event.type === "done") {
            router.push(`/analise/${event.analysisId}`);
            return;
          }
          if (event.type === "error") throw new Error(event.message);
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
            escolha o carro · define o orçamento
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
              <select className="field" value={brand} onChange={(e) => pickBrand(e.target.value)}>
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
                modelo
              </span>
              <input
                className="field"
                list="carai-modelos"
                autoComplete="off"
                value={modelText}
                disabled={!models.length}
                placeholder={models.length ? "digite para filtrar…" : "escolha a marca primeiro"}
                onChange={(e) => {
                  const text = e.target.value;
                  setModelText(text);
                  void resolveModel(text);
                }}
              />
              <datalist id="carai-modelos">
                {models.map((m) => (
                  <option key={m.codigo} value={m.nome} />
                ))}
              </datalist>
            </label>

            <label className="block">
              <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-ink-2">
                ano
              </span>
              <select
                className="field"
                value={year}
                disabled={!years.length}
                onChange={(e) => setYear(e.target.value)}
              >
                <option value="">—</option>
                {years.map((y) => (
                  <option key={y.codigo} value={y.codigo}>
                    {y.nome}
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
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="btn"
              disabled={busy || !brand || !model || !year}
              onClick={start}
            >
              {busy ? "analisando…" : "rodar análise"}
            </button>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-2">
              1 carro por análise · chave dedicada por provedor
            </p>
          </div>

          {steps.length > 0 && (
            <ul className="mt-5 space-y-1 border-t border-rule pt-4 font-mono text-[11px]">
              {steps.map((s) => (
                <li key={s.step} className="flex flex-wrap items-baseline gap-2">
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
                  <span className="uppercase tracking-[0.12em]">
                    {STEP_LABEL[s.step] ?? s.step}
                  </span>
                  {s.detail && <span className="text-ink-2">{s.detail}</span>}
                </li>
              ))}
            </ul>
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
