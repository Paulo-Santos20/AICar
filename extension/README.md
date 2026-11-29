# Coletor CARAÍ (Chrome/Edge)

1. Defina `COLLECTOR_TOKEN` no `.env` do servidor (e no provedor, em produção).
2. `chrome://extensions` → habilite **Modo do desenvolvedor** → **Carregar sem compactação** → selecione esta pasta.
3. Abra o ícone da extensão, cole o token e confira o endereço do app → **Salvar**.
4. Deixe o navegador aberto: a coleta roda a cada hora, 3 carros por vez, em rodízio. **Coletar agora** força um lote.

O token fica em `chrome.storage.local`, é enviado só como `Authorization: Bearer ...` e nunca aparece no banco nem no frontend. A extensão não envia chaves de API: ela lê as páginas com o IP/cookies do navegador e o servidor reaproveita os parsers existentes.
