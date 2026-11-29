import { CRITERIA } from "./ranking.ts";
import type { SearchHit } from "./search.ts";

export type CarInput = {
  brand: string;
  model: string;
  year: number;
  version?: string | null;
  fuel?: string | null;
};

function anchors() {
  return CRITERIA.filter((c) => c.id !== "preco")
    .map((c) => `- ${c.id}: ${c.anchors}`)
    .join("\n");
}

function searchBlock(hits: SearchHit[]) {
  if (!hits.length) return "NENHUM RESULTADO DE BUSCA DISPONÍVEL.";
  return hits
    .map((h, i) => `[${i + 1}] ${h.title}\nURL: ${h.url}\n${h.content}`)
    .join("\n\n");
}

const DETAILS_BLOCK = `{
    "consumo": {"cidade": 11.9, "estrada": 15.5, "fonte": "Inmetro — https://..."},
    "desempenho": {"motor": "1.0 Turbo Flex 12V", "potencia": 116, "torque": 200, "zeroA100": 9.8, "velocidadeMax": 190, "peso": 1120, "fonte": "Quatro Rodas — https://..."},
    "ipva": {"percentual": 4, "valor": 2135, "estado": "SP"},
    "manutencao": {"revisao": 850, "pecas": "faixa média", "nota": 6.5},
    "observacoes": {"bons": ["..."], "ruins": ["..."]}
  }`;

const CAMBIO_RULE = `Se o CARRO for automático, NUNCA use ficha de versão manual (Mec.) como fonte: ignore o resultado e devolva null se não houver fonte do câmbio correto.`;
const FONTE_RULE = `Proibido como fonte de número: YouTube, Facebook, Instagram, TikTok, marketplace e página de loja — nesses casos devolva null.`;
const CONSUMO_RULES = `- consumo: km/l com gasolina, cidade e estrada. Use SOMENTE medição oficial Inmetro/PBEV, fabricante ou teste publicado (Quatro Rodas etc.) com URL. NUNCA use "relatos de proprietários", estimativa ou opinião de fórum como fonte. ${FONTE_RULE} Sem os dois números com gasolina na fonte, devolva null. ${CAMBIO_RULE} fonte = nome da publicação e a URL literal do resultado.`;
const DESEMPENHO_RULES = `- desempenho: motor (descrição curta), potencia em cv, torque em Nm (se a fonte mostrar kgf·m ou kgm, multiplique por 9,81 e arredonde), zeroA100 em SEGUNDOS, velocidadeMax em km/h, peso em kg. Se a fonte citar gasolina e etanol, use gasolina. ${CAMBIO_RULE} ${FONTE_RULE} fonte = nome e URL literal do resultado. null sem número na fonte. Não converta "0 a 100" em km/h nem invente velocidade.`;
const CONFIANCA_RULE = `- confiabilidade e manutenção: anúncio, loja, vídeo ou rede social não são fonte técnica. "Marca confiável" sem defeito ou risco concreto não sustenta nota alta; risco conhecido do motor (ex.: correia banhada a óleo) reduz a nota quando o histórico não está comprovado.`;

const DETAILS_RULES = `${CONSUMO_RULES}
${DESEMPENHO_RULES}
- ipva: alíquota anual (%) e valor em R$ no estado citado pela fonte; se a fonte omitir o estado, use Pernambuco (2,4% da FIPE de referência).
- manutencao: revisao = R$ da revisão de 10 mil km; pecas = "baratas|média|caras"; nota 0-10.
- observacoes: até 3 frases curtas em "bons" e 3 em "ruins", só o que aparece repetido nas fontes. NUNCA liste como defeito a ausência de item incomum na categoria (teto solar, ADAS, sensores, computador de bordo em carro com painel digital). Sem ponto ruim concreto, devolva [].
${CONFIANCA_RULE}
- Bloco sem evidência: devolva null nos campos e [] nas listas.`;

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
  "details": ${DETAILS_BLOCK},
  "summary": "2 frases sobre o custo-benefício deste carro"
}

CRITÉRIOS (todos os 8, julgamento 0–10 com base nas fontes):
${anchors()}

CUSTOS E USO:
${DETAILS_RULES}

REGRAS DURAS:
1. A URL de cada oferta tem que ser copiada LITERALMENTE de um resultado acima. Nunca invente, complete ou altere um link.
2. Sem anúncio nos resultados? Devolva "offers": [].
3. Preço só se aparecer nos resultados. Sem preço explícito, use price: null.
4. Notas absolutas 0-10 com UMA casa decimal (6.4, 7.8). Não repita a mesma nota em critérios diferentes.
5. Preço em reais, número puro (sem "R$", sem ponto de milhar).
6. Não inclua o critério "preco": ele é calculado pelo sistema.
7. Máximo de 8 ofertas.
8. Confiabilidade e manutenção: anúncio, loja, vídeo ou rede social não são fonte técnica. "Marca confiável" sem nomear defeito/risco concreto não sustenta nota alta; riscos conhecidos do motor (ex.: correia banhada a óleo) reduzem a nota quando o histórico não está comprovado.`;
}

export function reviewPrompt(car: CarInput, budget: number, research: unknown) {
  return `Você é um revisor técnico. Abaixo está uma análise automotiva feita por outro modelo para o carro ${car.brand} ${car.model} ${car.year}${car.version ? ` ${car.version}` : ""}, orçamento R$ ${budget.toFixed(0)}.

ANÁLISE ORIGINAL:
${JSON.stringify(research).slice(0, 9000)}

Sua tarefa: corrigir notas claramente erradas e remover ofertas sem URL. Devolva o MESMO formato JSON:
{"criteria":[{"id":"...","score":0-10,"rationale":"...","confidence":"alta|media|baixa"}],"offers":[{"title":"...","price":number|null,"url":"https://...","source":"..."}],"details":{"consumo":{"cidade":number|null,"estrada":number|null,"fonte":"..."},"desempenho":{"motor":"...","potencia":number|null,"torque":number|null,"zeroA100":number|null,"velocidadeMax":number|null,"peso":number|null,"fonte":"..."},"ipva":{"percentual":number|null,"valor":number|null,"estado":"..."},"manutencao":{"revisao":number|null,"pecas":"...","nota":number|null},"observacoes":{"bons":["..."],"ruins":["..."]}},"notes":"o que você corrigiu"}

Regras: mantenha os 8 critérios e o bloco details; notas com uma casa decimal; não invente URL nem número; se um valor estiver certo, devolva igual. Se manutencao.nota ou observacoes.ruins divergirem de uma nota em 2+ pontos, corrija a nota. Responda só o JSON.`;
}

/** Schema nativo do Gemini para o backfill de custos/uso (sem os critérios). */
export const DETAILS_SCHEMA = {
  type: "OBJECT",
  properties: {
    consumo: {
      type: "OBJECT",
      properties: {
        cidade: { type: "NUMBER", nullable: true },
        estrada: { type: "NUMBER", nullable: true },
        fonte: { type: "STRING", nullable: true },
      },
    },
    desempenho: {
      type: "OBJECT",
      properties: {
        motor: { type: "STRING", nullable: true },
        potencia: { type: "NUMBER", nullable: true },
        torque: { type: "NUMBER", nullable: true },
        zeroA100: { type: "NUMBER", nullable: true },
        velocidadeMax: { type: "NUMBER", nullable: true },
        peso: { type: "NUMBER", nullable: true },
        fonte: { type: "STRING", nullable: true },
      },
    },
    ipva: {
      type: "OBJECT",
      properties: {
        percentual: { type: "NUMBER", nullable: true },
        valor: { type: "NUMBER", nullable: true },
        estado: { type: "STRING", nullable: true },
      },
    },
    manutencao: {
      type: "OBJECT",
      properties: {
        revisao: { type: "NUMBER", nullable: true },
        pecas: { type: "STRING", nullable: true },
        nota: { type: "NUMBER", nullable: true },
      },
    },
    observacoes: {
      type: "OBJECT",
      properties: {
        bons: { type: "ARRAY", items: { type: "STRING" } },
        ruins: { type: "ARRAY", items: { type: "STRING" } },
      },
    },
  },
  required: ["consumo", "ipva", "manutencao", "observacoes"],
};

export function detailsPrompt(
  car: CarInput,
  hits: SearchHit[],
  focus: "full" | "consumo" | "desempenho" = "full",
  fipe: number | null = null,
) {
  const rules =
    focus === "consumo"
      ? `${CONSUMO_RULES}\n- Preencha só o bloco consumo; devolva null/[] nos demais.`
      : focus === "desempenho"
        ? `${DESEMPENHO_RULES}\n- Preencha só o bloco desempenho; devolva null/[] nos demais.`
        : DETAILS_RULES;
  return `Você extrai custos e opiniões reais sobre um carro brasileiro. Use SOMENTE os resultados de busca abaixo e responda apenas com JSON.

CARRO: ${car.brand} ${car.model} ${car.year}${car.fuel ? ` (${car.fuel})` : ""}
${fipe ? `FIPE DE REFERÊNCIA: R$ ${fipe.toFixed(0)} (use para o IPVA de Pernambuco quando a fonte omitir o estado)` : ""}

RESULTADOS DE BUSCA:
${searchBlock(hits)}

FORMATO EXATO:
${DETAILS_BLOCK}

REGRAS:
${rules}`;
}

const RANKING_REVIEWED = CRITERIA.filter(
  (c) => !["preco", "consumo", "manutencao"].includes(c.id),
).map((c) => c.id);

export const RANKING_UPDATE_SCHEMA = {
  type: "OBJECT",
  properties: {
    updates: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          analysisId: { type: "INTEGER" },
          scores: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                id: { type: "STRING" },
                score: { type: "NUMBER" },
                rationale: { type: "STRING" },
                confidence: { type: "STRING", nullable: true },
              },
              required: ["id", "score", "rationale"],
            },
          },
        },
        required: ["analysisId", "scores"],
      },
    },
  },
  required: ["updates"],
};

export function rankingPrompt(payload: unknown) {
  return `Você mantém o ranking de custo-benefício do CARAÍ. Revise as notas 0–10 dos critérios qualitativos de cada carro com base nos preços atuais (incluindo os digitados pelo usuário), na FIPE, no orçamento e nas estatísticas das ofertas.

DADOS:
${JSON.stringify(payload).slice(0, 12000)}

RUBRICA (julgamento 0–10 de cada critério com base nas fontes):
${anchors()}

REGRAS:
1. Responda só JSON: {"updates":[{"analysisId":n,"scores":[{"id":"criterio","score":0.0,"rationale":"1 frase em pt-BR citando a evidência","confidence":"baixa"}]}]}. Use "confidence":"baixa" SOMENTE quando o dado do critério estiver n/d; nos demais omita.
2. Copie analysisId da lista. Nunca invente id nem critério. Não envie "preco", "consumo" ou "manutencao": são calculados pelo sistema.
3. Devolva uma nota e uma rationale PRÓPRIA para TODOS os critérios permitidos de TODOS os carros da lista.
4. Notas com UMA casa decimal (ex.: 6.4, 7.8). Proibido concentrar em 0, 5 ou 10, e proibido repetir a mesma nota em todos os critérios.
5. Revenda/liquidez: use ofertas.total, ofertas.leiloes e a distância entre precoAtual e fipe. Muitas ofertas e preço perto da FIPE = vende rápido, nota alta; poucas ofertas e deságio grande = nota baixa. A justificativa de revenda deve citar prazo de venda ou deságio — nunca copiar texto de preço dos outros critérios.
6. Desempenho: USE o campo "desempenho" e cite "desempenhoFonte" na rationale. Nunca diga que é rápido sem número. Se estiver "n/d", escreva "n/d" e marque confidence "baixa".
7. Confiabilidade: cite defeito ou risco concreto apontado em "observacoes.ruins"; "marca confiável", anúncio e loja não são evidência. Motor com correia banhada a óleo sem histórico comprovado não merece nota alta.
8. rationale curta, em português, citando o número ou defeito que motivou a nota. Critérios permitidos: ${RANKING_REVIEWED.join(", ")}.`;
}
