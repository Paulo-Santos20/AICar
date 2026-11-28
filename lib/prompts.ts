import { CRITERIA } from "./ranking";
import type { SearchHit } from "./search";

export type CarInput = {
  brand: string;
  model: string;
  year: number;
  version?: string | null;
  fuel?: string | null;
};

const REVIEWED = CRITERIA.filter((c) => c.id !== "preco");

function anchors() {
  return REVIEWED.map((c) => `- ${c.id}: ${c.anchors}`).join("\n");
}

function searchBlock(hits: SearchHit[]) {
  if (!hits.length) return "NENHUM RESULTADO DE BUSCA DISPONÍVEL.";
  return hits
    .map((h, i) => `[${i + 1}] ${h.title}\nURL: ${h.url}\n${h.content}`)
    .join("\n\n");
}

export function researchPrompt(
  car: CarInput,
  budget: number,
  fipe: number | null,
  hits: SearchHit[],
) {
  return `Você é um analista automotivo brasileiro. Analise o carro abaixo usando SOMENTE os resultados de busca fornecidos e responda apenas com JSON.

CARRO: ${car.brand} ${car.model}${car.version ? ` ${car.version}` : ""} ${car.year}${car.fuel ? ` (${car.fuel})` : ""}
ORÇAMENTO DO COMPRADOR: R$ ${budget.toFixed(0)}
${fipe ? `PREÇO FIPE DE REFERÊNCIA: R$ ${fipe.toFixed(0)}` : "PREÇO FIPE: não disponível"}

RESULTADOS DE BUSCA:
${searchBlock(hits)}

FORMATO EXATO (nada além do JSON):
{
  "criteria": [
    {"id": "manutencao", "score": 0-10, "rationale": "1 frase citando a evidência", "confidence": "alta|media|baixa"}
  ],
  "offers": [
    {"title": "descrição do anúncio", "price": 52900, "url": "https://...", "source": "webmotors"}
  ],
  "summary": "2 frases sobre o custo-benefício deste carro"
}

CRITÉRIOS (todos os 8, rubrica absoluta):
${anchors()}

REGRAS DURAS:
1. A URL de cada oferta tem que ser copiada LITERALMENTE de um resultado acima. Nunca invente, complete ou altere um link.
2. Sem anúncio nos resultados? Devolva "offers": [].
3. Preço só se aparecer nos resultados. Sem preço explícito, use price: null.
4. Notas absolutas 0-10. Sem evidência para um critério, dê nota e use confidence: "baixa".
5. Preço em reais, número puro (sem "R$", sem ponto de milhar).
6. Não inclua o critério "preco": ele é calculado pelo sistema.
7. Máximo de 8 ofertas.`;
}

export function reviewPrompt(car: CarInput, budget: number, research: unknown) {
  return `Você é um revisor técnico. Abaixo está uma análise automotiva feita por outro modelo para o carro ${car.brand} ${car.model} ${car.year}${car.version ? ` ${car.version}` : ""}, orçamento R$ ${budget.toFixed(0)}.

ANÁLISE ORIGINAL:
${JSON.stringify(research).slice(0, 9000)}

Sua tarefa: corrigir notas claramente erradas e remover ofertas sem URL. Devolva o MESMO formato JSON:
{"criteria":[{"id":"...","score":0-10,"rationale":"...","confidence":"alta|media|baixa"}],"offers":[{"title":"...","price":number|null,"url":"https://...","source":"..."}],"notes":"o que você corrigiu"}

Regras: mantenha os 8 critérios; não invente URL; se uma nota estiver certa, devolva igual. Responda só o JSON.`;
}
