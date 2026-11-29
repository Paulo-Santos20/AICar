# Coletor CARAÍ (Chrome/Edge)

1. Defina `COLLECTOR_TOKEN` no `.env` do servidor (e no provedor, em produção).
2. `chrome://extensions` → habilite **Modo do desenvolvedor** → **Carregar sem compactação** → selecione esta pasta.
3. Abra o ícone da extensão, cole o token e confira o endereço do app → **Salvar**.
4. Deixe o navegador aberto: a coleta roda a cada hora, 3 carros por vez, em rodízio. **Coletar agora** força um lote.

Tudo corre em segundo plano, sem abrir abas: busca e detalhes são `fetch` com os cookies/IP do navegador, incluindo a Napista (a foto vem do JSON-LD da busca). Anúncios antigos sem foto entram na fila `/api/collect/missing` e são enriquecidos no mesmo ciclo. Para valer as mudanças, recarregue a extensão em `chrome://extensions`.

O token fica em `chrome.storage.local`, é enviado só como `Authorization: Bearer ...` e nunca aparece no banco nem no frontend. A extensão não envia chaves de API: o servidor reaproveita os parsers existentes. O Webmotors pode devolver 403 intermitente; os demais continuam.
