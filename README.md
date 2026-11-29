# CARAÍ

Laudo de custo-benefício para escolher carro. FIPE como preço de referência,
Tavily como busca (fontes reais com URL), Gemini como extrator, Groq como revisor,
e um ranking com rubrica absoluta 0–10 que você ajusta por peso.

## Rodar

```bash
npm install
cp .env.example .env      # preencha DATABASE_URL e as chaves
npm run db:push           # cria as tabelas
npm run dev
```

Postgres grátis: [neon.tech](https://neon.tech). Em produção use a connection
string com `-pooler`.

## Chaves

```
GEMINI_KEYS=AIza...|pessoal,AIza...|trabalho
GROQ_KEYS=gsk_...|principal,gsk_...|reserva
TAVILY_KEYS=tvly-...|principal
```

Use `|` como separador de rótulo — `#` abre comentário em `.env` e corta a lista.

- Uma análise aluga **uma chave por provedor** (LRU entre as saudáveis).
- `429/403/5xx` → a chave entra em cooldown e a próxima assume (máx. 3 tentativas).
- O cooldown vive no Postgres, então sobrevive a cold start.
- A chave nunca vai para o banco nem para a tela: só `slot` + rótulo.
- Tavily grátis = 1.000 créditos/mês, 2 por análise.

## Como a análise funciona

1. `POST /api/analyses` recebe até 3 carros, cria cada um (dedup por marca+modelo+ano+versão),
   chama a FIPE e transmite o progresso em NDJSON com `carIndex` (análises em paralelo).
   Modelos já analisados são ocultos do formulário.
2. Tavily faz 2 buscas (preço/anúncios e mecânica/consumo) e devolve trechos com URL.
3. Gemini estrutura os 8 critérios e as ofertas **usando só os resultados da busca**.
4. Groq revisa: divergência de 2+ pontos vira média com confiança "baixa".
5. Oferta com URL fora da lista da busca é descartada — o modelo inventa link com
   convicção. Sem URL, a oferta vira `estimate` e **não entra na mediana**.
6. O critério **preço** não vem da IA: `10` até metade do orçamento, `5` no teto,
   `0` em 1,5× o teto.

O ranking recalcula no cliente ao mover os pesos — não refaz chamada de IA.

## Preços de mercado

`.github/workflows/precos.yml` chama `POST /api/cron/prices` a cada hora e atualiza
**um** carro por vez (o mais antigo sem checagem nas últimas 24 h). A busca alterna
`usado`/`novo` conforme a hora; só entra anúncio com URL do Tavily e preço `R$ ...`
plausível (0,5×–2× o FIPE). Páginas da tabela FIPE são ignoradas. As ofertas antigas
não-FIPE são substituídas e `marketMedian` é recalculado — como `scores.preco` é
derivado dele na leitura, a posição no ranking muda sem reescrever notas.

Falha na verificação: `POST /api/cron/process` (10 em 10 min) reprocessa a fila e
tenta de novo até 3 vezes, a cada 10 min. Tentativas e erros aparecem em
`/acompanhamento`, junto com as linhas `runs`.

## Coleta pelo navegador (extensão)

`extension/` tem uma extensão MV3 que varre 13 fontes com o IP e os cookies do
Chrome — OLX, Webmotors, Mobiauto, Napista, UsadosBR, ServiceShopping, Shopping
do Automóvel, Auto Parvi, Carro's, Seu Carro PE, FD Veículos, PB Automóveis e
Pernambuco Autos — a cada 20 minutos, 4 carros por vez em rodízio. Ela não tem
chave de API: envia HTML/JSON bruto para `/api/collect/ingest` com um
`COLLECTOR_TOKEN` próprio. O token fica só no `chrome.storage.local`; veja
`extension/README.md` para instalar. Tudo corre em segundo plano, sem abrir abas:
cada carro gera 24 páginas de busca (2 da OLX, 1 da Webmotors, 2 da Mobiauto, 3
anos da Napista, 2 da UsadosBR, 2 de ServiceShopping, 2 do Shopping do Automóvel,
2 da Auto Parvi, 1 da Carro's, 2 de Seu Carro PE, 2 da FD Veículos, 2 da PB
Automóveis e 1 da Pernambuco Autos) e até 16 detalhes.
O detalhe da OLX lê descrição integral e galeria do JSON-LD, specs do `dataLayer`
e as seções de opcionais, diferenciais e informações adicionais do HTML; a
Webmotors lê `PhotoPath`/`Media.Photos` da API e a Napista e a UsadosBR leem
`__NEXT_DATA__`. Tudo alimenta `/consulta`, que pagina 20 anúncios
por vez, filtra no banco e abre a galeria em tela cheia. Anúncios com foto ou
descrição incompletas entram em `/api/collect/missing` e são varridos em lotes
retomáveis pelo botão **Varrer fotos** ou pelo ciclo automático. Só entram
anúncios de Pernambuco: a busca usa filtro estadual e o detalhe remove anúncios
de outro estado; respostas 404/410 apagam o anúncio em todas as análises.

## Limites conhecidos

- Função da Vercel (Hobby) tem ~60 s: a análise faz no máximo 4 chamadas externas,
  com timeout de 10 s (FIPE/Tavily), 20 s (Gemini) e 15 s (Groq).
- Grounding do Gemini é pago (429 nas chaves grátis) — por isso a busca é Tavily.
  Tavily grátis = 1.000 créditos/mês: 2 por análise + até 1 por hora no refresh
  de preço (~720/mês), deixando ~280 para novas análises.
- Groq sem busca na web: ele revisa o que veio da busca, não pesquisa sozinho.
- Ofertas envelhecem. Toda linha tem data de captura e link.
- `APP_PASSWORD` liga Basic Auth em todas as rotas (`proxy.ts`). Sem ela, o app
  fica aberto no dev. Em produção, **defina**; é uma senha única, não por usuário.
- `POST /api/analyses` aceita no máximo 3 análises por IP a cada 10 min,
  contando cada carro do lote (contador em memória por instância — reinicia no cold start).
  O que excede **não dá erro**: entra na tabela `analysis_queue` com `scheduled_at = +10 min`
  e aparece em `/acompanhamento`. O workflow `.github/workflows/fila.yml` chama
  `POST /api/cron/process` a cada 10 min (3 itens por execução, `SKIP LOCKED`).
  Defina `CRON_SECRET` na Vercel e como secret de mesmo nome no GitHub; sem ele o
  endpoint do cron responde 401 e a fila não andará.

## Scripts

| comando | o que faz |
|---|---|
| `npm run dev` | app local |
| `npm test` | ranking + regressões (chaves, FIPE, JSON, URL, pesos) |
| `npm run db:push` | aplica o schema no Postgres |
| `npm run db:studio` | drizzle studio |
