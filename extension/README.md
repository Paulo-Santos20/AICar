# Coletor CARAÍ (Chrome/Edge)

1. Defina `COLLECTOR_TOKEN` no `.env` do servidor (e no provedor, em produção).
2. `chrome://extensions` → habilite **Modo do desenvolvedor** → **Carregar sem compactação** → selecione esta pasta.
3. Abra o ícone da extensão, cole o token e confira o endereço do app → **Salvar**.
4. Deixe o navegador aberto: a coleta roda a cada 20 minutos, 4 carros por vez, em rodízio. **Coletar agora** força um lote; **Varrer fotos** enriquece quem está com galeria/descrição incompleta. **Abrir log** mostra o histórico completo em uma página própria, com filtro, atualização automática e botão **Copiar log**.

Tudo corre em segundo plano, sem abrir abas: busca e detalhes são `fetch` com os cookies/IP do navegador. Cada carro varre 40 páginas: 2 da OLX, 1 da Webmotors (ano ±1), 2 da Mobiauto, 3 anos da Napista, 2 da UsadosBR, 2 do ServiceShopping (API), 12 do Shopping do Automóvel, 2 da Auto Parvi, 1 da Carro's, 2 de Seu Carro PE, 2 da FD Veículos, 4 da PB Automóveis, 1 da Pernambuco Autos, 3 da Localiza Seminovos e 1 da Carregados. As lojas têm estoque próprio em PE e são filtradas por modelo/ano no servidor. Uma fonte que devolve 403 entra em pausa de 30 minutos. Anúncios com foto faltando entram na fila `/api/collect/missing`; **Varrer fotos** inicia um alarme de 1 minuto que processa 4 grupos por tick até a fila zerar — o progresso aparece no log da popup e na página de log. Para valer as mudanças, recarregue a extensão em `chrome://extensions`.

O token fica em `chrome.storage.local`, é enviado só como `Authorization: Bearer ...` e nunca aparece no banco nem no frontend. A extensão não envia chaves de API: o servidor reaproveita os parsers existentes. Se a Webmotors devolver 403, a busca e o detalhe são refeitos por `r.jina.ai` e entregues ao mesmo parser; os demais sites continuam.
