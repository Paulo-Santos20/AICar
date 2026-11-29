# Coletor CARAÍ (Chrome/Edge)

1. Defina `COLLECTOR_TOKEN` no `.env` do servidor (e no provedor, em produção).
2. `chrome://extensions` → habilite **Modo do desenvolvedor** → **Carregar sem compactação** → selecione esta pasta.
3. Abra o ícone da extensão, cole o token e confira o endereço do app → **Salvar**.
4. Deixe o navegador aberto: a coleta roda a cada 20 minutos, 4 carros por vez, em rodízio. **Coletar agora** força um lote; **Varrer fotos** enriquece quem está com galeria/descrição incompleta.

Tudo corre em segundo plano, sem abrir abas: busca e detalhes são `fetch` com os cookies/IP do navegador. Cada carro varre 2 páginas da OLX, 1 da Webmotors (ano ±1), 2 da Mobiauto, 3 anos da Napista e 2 da UsadosBR (PE); uma fonte que devolve 403 entra em pausa de 30 minutos. Anúncios com foto faltando entram na fila `/api/collect/missing`; **Varrer fotos** inicia um alarme de 1 minuto que processa 2 grupos por tick até a fila zerar — o progresso aparece no log da popup. Para valer as mudanças, recarregue a extensão em `chrome://extensions`.

O token fica em `chrome.storage.local`, é enviado só como `Authorization: Bearer ...` e nunca aparece no banco nem no frontend. A extensão não envia chaves de API: o servidor reaproveita os parsers existentes. O Webmotors pode devolver 403 intermitente; os demais continuam.
