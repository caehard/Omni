# Omni — contexto do projeto

Sistema de RPG **autoral** (em testes) + **mesa virtual própria ("TTS")** para ele. O autor é o dono deste repositório; escreva com ele em **português**.

## Regras de trabalho (pedidas pelo autor)

1. **Toda mudança deve ser commitada e enviada** para `https://github.com/caehard/Omni` (branch `main`). Mensagens de commit em português.
2. **Em caso de dúvida sobre regras, pergunte ao autor antes de assumir.** O livro tem contradições conhecidas. Registre decisões e pendências em [`docs/pendencias.md`](docs/pendencias.md) (decisões D1–D40 até agora; nenhuma pendência aberta).
3. Ao propor opções de regra, ofereça alternativas concretas (o autor escolhe).

## Estrutura

| Caminho | O que é |
|---|---|
| `docs/livro/*.md` | Livro de regras V4 em Markdown (fonte de verdade das regras), um arquivo por capítulo; índice + referência rápida em `docs/livro/README.md` |
| `docs/pendencias.md` | Decisões tomadas (tabela D#) e itens adiados |
| `docs/ficha/ficha.html` | Ficha imprimível A4 (3 páginas), estilo da ficha original do autor |
| `data/*.json` | Regras estruturadas lidas pelo TTS (sistema, aptidões, habilidades, condições, palavras-chave, tipos de dano, equipamentos, tabelas, modelo de personagem) |
| `vtt/` | Protótipo do TTS: HTML/CSS/JS puro (ES modules), sem build |
| `vtt/js/system/` | Lógica de regras, independente da UI (`dice.js`, `actor.js`, `combat.js`, `config.js`) — pensada para portar ao Foundry VTT |
| `vtt/js/ui/` | Interface (ficha, chat, diálogo de rolagem, mapa, painel lateral) |
| `vtt/js/system/acoes.js` · `ui/acoes.js` · `ui/quickbar.js` | Ações automatizadas do livro (puro/testado: `listarAcoes`, `atalhosPadrao`, queda, cabeça danificada, desarme) · execução de cada ação (ataque e variações, bloqueio, esquiva, desarmar, agarrar, mover, morte, estabilizar, queda, conjurar) · barra de ações rápidas no mapa (teclas 1–9). Atalhos do personagem em `system.atalhos` (ids ou `{id:'custom:…', nome, preset}`) |
| `vtt/js/ui/sheet.js` | Ficha em formato de app: cabeçalho fixo (barras, contadores, etiquetas) + abas Ações/Atributos/Equipamento/Habilidades/Poderes/Dados. CSS usa container queries (`@container ficha`), não a largura da tela |
| `vtt/js/core/store.js` | Estado único (`state`, compartilhado) + `local` (só deste jogador: alvo, cena vista). `scene()` = cena mostrada. `migrate()` converte mesas antigas (v1 `cena` → v2 `cenas[]` + `cenaAtiva`). Offline salva em localStorage; online chama o hook de sincronização |
| `vtt/js/core/history.js` | Ctrl+Z/Ctrl+Y: guarda as operações inversas das mudanças locais (não do chat nem dos outros jogadores) |
| `vtt/js/ui/board.js` | Mapa: tokens com `tamanho` 1–4, seleção (caixa/Shift), arrasto em grupo, ping (evento passageiro `/evento`), zonas |
| `vtt/js/ui/token-hud.js` · `ui/scenes.js` | Menu do token selecionado (canto do mapa) · aba Cenas e aviso de “vendo outra cena” |
| `vtt/js/ui/tools.js` · `ui/layers.js` | Paleta de ferramentas (régua com pontos compartilhada via evento `regua`, desenho, área, borracha, névoa) · desenho das camadas e geometria pura (áreas, névoa, borracha), em **quadrados**. `cena.desenhos[]` (cada um com `de` = autor) e `cena.nevoa = {ativa, revelado: {"x,y":1}}` |
| `vtt/js/ui/dice-tray.js` | Dados animados para cada rolagem nova (só visual; liga/desliga no 🎲 do Registro) |
| `vtt/js/core/sync-ops.js` | `diff`/`applyOps` do estado (set/del/ins; listas com `id`/`atorId` comparadas por identificador). **Espelhado em `servidor.py`** — mudou um, mude o outro e rode os dois testes |
| `vtt/js/core/sync-client.js` | Lógica de convergência sem rede (lotes pendentes, eco do próprio lote, reconexão) |
| `vtt/js/core/net.js` | Rede: SSE `/api/mesa/<nome>/eventos` + POST `/ops`, presença, status |
| `servidor.py` | Servidor da mesa (stdlib): serve só `vtt/`, `data/`, `docs/`; mesas em `mesas/<nome>.json` (gitignored, com a chave do mestre). **Papéis**: mestre = localhost sem cabeçalho de proxy, ou `chave`; jogador recebe `vista_jogador()` (sem ocultos, só a cena ativa, sem sussurros alheios) e cada op passa por `pode()`; recusa → o jogador recebe o estado de novo. Tem `diff` em Python (espelho do JS, casos em `vtt/tests/diff-casos.json`). `--online` abre túnel do cloudflared e expõe o link em `/api/ping` (`publico`) |
| `jogar-online.bat` / `.sh` | `servidor.py --online` |
| `abrir-omni.bat` / `.sh` · `tools/criar-atalho.ps1` | App no PC: liga o servidor (se preciso) e abre `vtt/inicio.html` numa janela do Edge (`--app`) · atalho com ícone na área de trabalho (`-ComWindows`: servidor junto com o Windows) |
| `vtt/inicio.html` · `js/inicio.js` · `css/inicio.css` | **Tela de início** do app (menu lateral no PC, abas embaixo no celular; rotas por `#`): **Início** (saudação, continuar, próxima sessão, personagens, campanhas) · **Campanhas** (capa = mapa da cena ativa ou 1ª imagem da biblioteca; mestrar/convidar/agendar/arquivar; criar `#f-nova`; jogador entra pelo nome) · **Personagens** (fichas por campanha; abre `./?mesa=…&ficha=<id>`) · **Agenda** (`mesas/agenda.json`; marcar/desmarcar pela chave, `.ics` com lembrete) · **Livro de regras** (`docs/livro` renderizado por `ui/markdown.js`, sumário, links entre capítulos, busca sem acento) · **Aparelhos e app** (endereços, link de conexão `inicio.html#chave=…`, APK, PWA). Dados em `GET /api/inicio?jogador=&chave=` (mestre vê tudo; jogador, só as mesas em que entrou e as fichas dele). `manifest.webmanifest` + `sw.js` (rede primeiro; `/api/` nunca em cache) + `icones/` (gerados por `tools/icones.py`) |
| Chave do servidor | `mesas/servidor.local.json`: chave de mestre válida em **todas** as mesas (`_eh_mestre` aceita a da mesa ou a do servidor). O cliente usa `omni-chave-<mesa>` ou, na falta, `omni-chave-servidor` do localStorage. Só quem está no PC do servidor recebe a chave em `/api/mesas` |
| `android/` · `tools/montar_apk.py` | App Android: `MainActivity.java` (WebView; ponte `window.OmniApp` com `conectar`, `trocarServidor`, `servidor`; seletor de arquivos; links de fora abrem no navegador; erro de rede volta à tela de conexão) e `assets/inicio.html` (endereço/link de conexão/convite, recentes). Montado **sem Gradle**: baixa JDK 17 + build-tools 34 + android-34 para `~/Omni-Android`, aapt2 → javac → d8 → zipalign → apksigner (chave em `~/Omni-Android/omni.keystore`, **não apagar**: atualizações precisam dela) → `dist/omni.apk` (gitignored), servido em `/app/omni.apk` |
| `gerador.py` | Ponte com o **ComfyUI local** (gerador de imagens): liga/desliga o processo (pasta em `gerador.local.json`, gitignored, gravado pelo instalador), monta os fluxos (`fluxo_sdxl`, `fluxo_qwen` — mesmo encadeamento do modelo oficial do Qwen-Image-Edit-2511), põe na fila, acompanha `/history` e devolve as imagens; o `servidor.py` as grava como itens **ocultos** da biblioteca (`Mesa.adicionar_biblioteca`). Rotas `/api/mesa/<m>/gerador/estado|trabalho|ligar|desligar|gerar`, só mestre |
| `data/gerador.json` | Calibração do gerador: modelos, amostragem (SDXL Lightning 6 passos/CFG 2/DPM++ SDE Karras; Qwen Lightning 4 passos/CFG 1/shift 3,1), proporções, modos (Cenário, Personagem, Cenário e personagem) com enquadramentos e textos-base, estilos, o **glossário PT→EN** (substantivos, adjetivos, expressões, `materiais`) e `personagens` (peso do pedido, gênero pelas palavras em português, traços por raça com negativos). Personagem usa **refinamento** (2ª passada 1,5×, denoise 0,45; `amostragem.sdxl.refinar`). **`loras`**: catálogo (id → arquivo + versão do Civitai); enquadramentos e estilos citam `loras: [{id, peso}]`, `antes` (palavra-gatilho no começo) e `amostragem` própria (mapa de batalha: LoRA Battlemaps, 30 passos, CFG 3,5). O navegador só manda ids; `gerador._loras` troca pelo arquivo, e LoRA não instalado fica de fora (`estado.loras` lista os instalados; a aba avisa) |
| `vtt/js/system/prompt.js` | Monta o pedido (puro, testado): `traduzir` (glossário, já na ordem do inglês: “chapéu preto” → black hat, “machado de batalha” → battle axe), `generoDoTexto`/`tracosDoTexto` (modo Personagem: pedido primeiro com peso), `mencoes`/`trocarMencoes` (`@Nome` → personagens da biblioteca), `montarPedido` (SDXL sem referência; Qwen com até 3 imagens: personagens citados + cenário opcional) |
| `vtt/js/core/files.js` | Arquivos da mesa: online vão para `POST /api/mesa/<m>/arquivos` (servidor confere tipo e assinatura; nome = hash; GET aceita Range); offline viram `data:` (até 8 MB). `guardarImagem` também faz a miniatura |
| `vtt/js/ui/library.js` · `token-maker.js` · `generator.js` · `music.js` | Abas **Biblioteca** (todos; `state.biblioteca[]`, seções Imagens/Personagens/Músicas/Outros, janela do item com mostrar a todos = evento `mostrar`, mapa, retrato, token, gerador) · **Criação de token** (`desenharToken`, PNG transparente; `ator.token` é desenhado inteiro no mapa) · **Gerador de imagens** (só mestre) · música para todos (`ui/music.js`: fila de arquivos e vídeos do YouTube; `state.musica.fila`, linha do tempo pura em `system/musica.js` — todos calculam a mesma faixa por `desde` + durações; player oficial do YouTube **visível** no canto do mapa, ≥200×200, regra do YouTube; volume por jogador). Músicas › Músicas/Playlists/YouTube; `state.playlists[]`; `state.djs[]` = jogadores que o mestre deixou controlar a música (`podeMusica()`; servidor: `controla_musica`) |
| `youtube.py` | Busca no YouTube para a biblioteca: com chave da Data API v3 (`youtube.local.json`, gitignored) ou lendo a página pública de resultados (`ytInitialData`); links colados pelo oEmbed. Rotas `GET /api/mesa/<m>/youtube?q=|link=` (mestre e DJs) e `POST …/youtube {chave_api}` (mestre do servidor). Nada é baixado |
| `tools/instalar-gerador.ps1` · `tools/baixar_loras.py` | Baixa ComfyUI portátil + ComfyUI-GGUF + modelos (~37 GB em `~/Omni-Gerador`) e grava `gerador.local.json` (mantendo o que já houver) · baixa os LoRAs do catálogo (Civitai pede chave de API: `gerador.local.json` › `civitai`, gitignored; retoma downloads cortados) |
| `tools/testar_gerador.py` | Testes do gerador e da biblioteca com um **ComfyUI de mentira** (fluxos, fila → biblioteca oculta, referências enviadas, erros legíveis, arquivos/Range/tipos recusados, permissões) e LoRAs (cadeia no fluxo, só ids do catálogo, ausente fica de fora) — 19 passando |
| `vtt/tests/` | `index.html`: regras, sincronização, cenas, desfazer, permissões, filtro de HTML, geometria de áreas/névoa, texto do gerador, desenho do token, ações da ficha, fila de música, markdown do livro, LoRAs no pedido (240 passando) · `multiplayer.html`: dois mestres + um jogador (`?como=jogador&jid=`) em iframes, com cliques e arrastos sintéticos (36 passando, precisa do servidor; usa `window.omni`) · casos JS/Python em `sync-casos.json` e `diff-casos.json` |
| `tools/testar_servidor.py` | Testes do servidor (operações, diff, vista do jogador, névoa, desenhos, permissões, papéis via túnel/chave, protocolo, arquivos bloqueados, estabilizar alheio, controle de mesas pela chave do servidor, tela de início e agenda, YouTube e DJs) — 28 passando |
| `tools/rodar_testes.py` · `tools/navegador.py` | Roda todos os testes (Python + navegador + multiplayer + tela de início: abas, livro e busca, criar mesa, celular + modo local) com o Edge sem tela · cliente CDP mínimo (stdlib) para testes e capturas de tela (`Navegador(url, largura, altura, celular=False)`) |
| `tools/extrair_habilidades.py` | Livro (cap. 08) → `data/habilidades.json`. Rode após editar habilidades |
| `tools/equipamentos.py` | Valida `data/equipamentos.json` pelos pontos de criação e regenera a tabela do livro (cap. 04, entre marcadores). Rode após editar equipamentos |
| `original/` | `.docx` V4 original e ficha antiga em PDF (não editar) |

## Como rodar e testar

```sh
./serve.sh   # ou: python servidor.py  (Windows: serve.bat)
python tools/testar_servidor.py
python tools/testar_gerador.py
python tools/rodar_testes.py   # tudo, inclusive navegador e multiplayer
python tools/montar_apk.py     # app Android → dist/omni.apk
```
- TTS: http://localhost:8000/vtt/ · Testes: /vtt/tests/ e /vtt/tests/multiplayer.html
- Com `python -m http.server` o TTS roda em modo local (sem `/api/ping` → sem multiplayer).
- Não funciona via `file://` (módulos/JSON bloqueados).
- Não há Node; tudo é JS puro + Python 3. Para rodar os testes do navegador sem tela: Edge headless com `--dump-dom --virtual-time-budget` funciona para `/vtt/tests/`, mas **trava com SSE** — para `multiplayer.html` use `?relatar=1` (grava o resultado em `mesas/resultado-teste.json`) e encerre o Edge depois.

## Núcleo das regras (resumo)

- Rola **Atributo + 1** dados; tipo do dado pelo nível do **Domínio** (−1 d100, 0 d20, 1 d12, 2 d10, 3 d8, 4 d6, 5 d4, 6 d2). Dado ≤ ND = sucesso; 1 natural = crítico. Teste: sucessos ≥ NS. Disputa: mais sucessos vence.
- 4 Domínios × 2 Atributos: Fortitude (Força, Destreza), Resiliência (Vitalidade, Ritmo), Mental (Raciocínio, Instinto), Controle (Potência, Reserva).
- Vida = 1 + Resiliência + 2×Vitalidade · Sanidade = Determinação + 1 · PT = 1 + Ritmo + Resiliência − cansaço(1–3) · Evasão = 7 − Fortitude · Resistência Geral/Mental = triangular do domínio · Pontos Especiais = 1 + Reserva · Conjuração = Controle · Slots = Força + 5 · Heroicos = 2 × nível.
- Dano final (D40) = dano − **máx(Resistência, Absorções fixas do tipo)** − Absorções modificadoras (+N/−N, bloqueio). Resistência = Geral, ou Mental p/ dano mental; armaduras são fixas. `defesaContra` em `system/actor.js`; na ficha, `system.absorcaoFixa` (fixas) e `system.absorcao` (modificadores).
- Recuperação: rápida (leve +1), curta (leve +3, grave +1, letal nada), prolongada (tudo).
- Distâncias em zonas; no mapa, blocos 2×2 e distância Manhattan em blocos (0 C, 1 D, 2–3 L, 4–7 ML, 8–15 EL, 16+ FC).

## Estado atual (2026-11-24)

- Feito: livro reformatado, ficha nova, dados JSON, TTS (fichas, rolagens, combate, dano/morte, mapa com zonas, descanso, armaduras, catálogo de 46 armas e 12 armaduras validadas).
- **Multiplayer por link** (2026-11-24): `servidor.py` + SSE/POST, várias mesas (`?mesa=`), nome do jogador, presença, convite, reconexão. Alvo é por jogador.
- **Jogar online + papéis** (2026-11-24): `jogar-online.bat` abre túnel cloudflared e mostra o link; mestre × jogador com permissões conferidas no servidor (donos das fichas via 🔑, fichas/tokens ocultos, `permissao` ver/nenhum, estimativa de vida, sussurros `/s`, `/m`, rolagem secreta `/gr`), link de co-mestre, “ver como jogador”, HTML do chat filtrado. Identidade do jogador = `omni-jogador-id` no localStorage.
- **Pesquisa de diferenciais** (pedido do autor): o que mais se elogia em VTTs — entrar por link sem conta (Owlbear), desenho tipo quadro branco e névoa de guerra (lista “mínimo” dos fóruns), dados animados (Dice So Nice, módulo muito instalado no Foundry), régua ao arrastar (Drag Ruler), música/ambiente (Alchemy).
- **D38**: nenhuma aptidão é vinculada a atributo (o teste pergunta). **D39**: queda é Contundente. **D40** (era P4): Absorção fixa substitui a Resistência se for maior; modificador soma depois. Adiados pelo autor: magias (tipos Mahi/Logi/Centi), Investigação e Exploração, Uso de Classes, Cidades.

- **Melhorias do VTT** (pedido do autor: ficar “fluido e completo como Roll20/Foundry”, mantendo o visual atual refinado). Plano em 4 pacotes, nesta ordem:
  1. ✅ Mapa e tokens: cenas, tamanhos, menu do token, ícones de condição, seleção múltipla, ping, desfazer.
  2. ✅ Desenho e medição: quadro branco, áreas de efeito (tamanho em zonas, atingidos), régua com vários pontos compartilhada.
  3. ✅ Mestre × jogador e névoa: papéis, donos, ocultos, sussurros, rolagens secretas, névoa (servidor filtra por jogador).
  4. Fluxo de jogo: ✅ dados animados, ✅ música, ✅ barra de ações rápidas (com a aba Ações). Falta: turno ativo destacado, diário/handouts.
- **Biblioteca + gerador de imagens local** (2026-11-24, pedido do autor): aba Biblioteca (todos) com Criação de token; aba Gerador de imagens (mestre) com 3 modos calibrados; ComfyUI instalado em `C:\Users\caean\Omni-Gerador` (RTX 3060 12 GB, 16 GB RAM). Testado de verdade: SDXL ~10 s por imagem (1ª ~30 s); Qwen com 2 personagens + cenário ~3,3 min (1ª da sessão ~13,5 min: 16 GB de RAM não comportam o Qwen 12,8 GB + leitor 9,4 GB juntos, o Windows usa o disco). Personagens saem fiéis às ilustrações. **LoRAs** (2026-12-09, pedido do autor; até 5 min por imagem é aceitável): comparados lado a lado em ComfyUI real — mapa de batalha com LoRA ficou bem melhor (mobília coerente, ~45 s); cidade de cima com muralhas (~20 s; às vezes uma assinatura falsa no canto); nos personagens o ganho é pequeno, então os LoRAs viraram estilos opcionais. Descartados: Battlemap com grade (borrado, grade desalinhada), Hand Detail (sem diferença), D&D Character Sheet. Baixado e ainda não testado: `omni_qwen_angulos.safetensors` (fal, ângulos de câmera no Qwen).
- **Ficha nova + aba Ações + atalhos** (2026-12-08, pedido do autor: ficha “de aplicativo”, rolagens do livro automatizadas, atalhos por personagem): ver `system/acoes.js`. P2/P3 decididas (D38/D39).
- **Tela de início nova** (2026-12-09, pedido do autor: “muito feia e pouco comercial”; abas de livro, personagens e campanhas agendadas): ver `vtt/inicio.html`. Mesas `teste-*`/`app-*` ficam escondidas (botão para mostrar).
- **App no PC e no Android** (2026-12-08, pedido do autor: “criar e controlar mesas de onde estiver, com qualquer dispositivo”): tela Mesas, chave do servidor, PWA, layout de celular (barra Mapa/Fichas/Registro), APK montado e assinado (48 KB; não testado num aparelho real ainda). O PC do autor tem Tailscale ativo (o celular dele está na mesma rede Tailscale) — é o caminho recomendado para acesso de fora.
- **D37** (era P1): zona → blocos usa sempre o limite de cima (C 0, D 1, L 3, ML 7, EL 15). A ferramenta de área tem o tamanho em zona (`fixedArea` em `ui/layers.js`) ou livre.

## Próximos passos possíveis

1. Continuar os pacotes 2–4 acima.
2. Catálogo de magias quando o autor definir o sistema.
3. Futuro: portar `vtt/js/system` + `data/` para um sistema do Foundry VTT.

## Notas de ambiente

- No PC original, o `gh` ativo era outra conta sem permissão de push; o repositório usa um credential helper **local** com o token da conta `caehard`. Em outro PC, basta estar autenticado com uma conta que tenha push em `caehard/Omni`.
- PC Windows (desde 2026-11-24): sem `gh` e sem Node; Python 3.12 e Edge disponíveis. O push precisa que o autor se autentique uma vez (o terminal do Claude não abre janela de login).
