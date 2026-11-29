/** Veredito comparativo: prompt, hash e fallback sem IA. Tudo puro para testar. */

import { createHash } from "node:crypto";
import { describeCar, type ChatRow } from "./chat.ts";
import { CRITERIA, composite } from "./ranking.ts";

function carName(row: ChatRow) {
  return `${row.car.brand} ${row.car.model} ${row.car.year}`;
}

/** Texto compacto dos dois carros, na ordem exibida (A e B). */
export function describePair(rows: ChatRow[]) {
  return rows.map(describeCar).join("\n\n---\n\n");
}

/** Muda quando nota, preço ou detalhe muda; par diferente tem hash diferente. */
export function verdictHash(rows: ChatRow[]) {
  return createHash("sha1").update(describePair(rows)).digest("hex");
}

export function verdictPrompt(rows: ChatRow[]) {
  const [a, b] = rows;
  return `Você é o analista do CARAÍ. Escreva o VEREDITO de um comparativo entre dois carros usados, usando SOMENTE os dados abaixo.

CARRO A: ${carName(a)}
CARRO B: ${carName(b)}

DADOS:
${describePair(rows)}

REGRAS:
- Português do Brasil, texto corrido, sem markdown e sem títulos.
- 2 ou 3 parágrafos curtos (máximo ~180 palavras).
- 1º parágrafo: em que o carro A leva vantagem, com os números.
- 2º parágrafo: em que o carro B leva vantagem, com os números.
- Último parágrafo: qual dos dois você escolheria e por quê, em uma frase direta.
- Cite números quando existirem (preço, km/l, segundos, km/h, notas). Se um dado estiver n/d, diga "não consta" em vez de inventar.
- Não invente, não use conhecimento geral, não fale de "revisão" nem de notas internas.
- Preço de leilão fica fora da mediana; preço digitado pelo usuário entra. Respeite isso.
- Se os dois empatarem num ponto, diga que empatam.`;
}

/** Mesmo formato do veredito, gerado por regra se o Groq falhar. */
export function fallbackVerdict(rows: ChatRow[]) {
  const [a, b] = rows;
  const scoreOf = (row: ChatRow, id: string) =>
    row.scores.find((s) => s.criterion === id)?.score;
  const winsA: string[] = [];
  const winsB: string[] = [];
  for (const c of CRITERIA) {
    const sa = scoreOf(a, c.id);
    const sb = scoreOf(b, c.id);
    if (typeof sa !== "number" || typeof sb !== "number") continue;
    const label = `${c.label.toLowerCase()} (${sa.toFixed(1)} a ${sb.toFixed(1)})`;
    if (sa - sb >= 0.5) winsA.push(label);
    else if (sb - sa >= 0.5) winsB.push(label);
  }
  const scores = (row: ChatRow) =>
    Object.fromEntries(row.scores.map((s) => [s.criterion, s.score]));
  const ca = composite(scores(a));
  const cb = composite(scores(b));
  const winner = ca === cb ? null : ca > cb ? a : b;
  const p1 = winsA.length
    ? `${carName(a)} leva vantagem em ${winsA.join(", ")}.`
    : `${carName(a)} não abre vantagem clara em nenhum critério.`;
  const p2 = winsB.length
    ? `${carName(b)} leva vantagem em ${winsB.join(", ")}.`
    : `${carName(b)} não abre vantagem clara em nenhum critério.`;
  const p3 = winner
    ? `No conjunto, a escolha é ${carName(winner)} (${Math.max(ca, cb).toFixed(1)} contra ${Math.min(
        ca,
        cb,
      ).toFixed(1)}), porque soma mais pontos nos critérios com peso.`
    : `No conjunto, os dois empatam (${ca.toFixed(1)} a ${cb.toFixed(
        1,
      )}); a escolha depende do critério que você mais valoriza.`;
  return [p1, p2, p3].join("\n\n");
}
