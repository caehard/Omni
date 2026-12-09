# Omni

Sistema de RPG autoral (em fase de testes) e sua **mesa virtual (TTS)** própria.

O Omni é um sistema de parada de dados: rola-se **Atributo + 1** dados, cujo tipo depende do nível do **Domínio** (d20 → d2), e cada dado **≤ ND** é um sucesso. Combate por **Pontos de Tempo**, distâncias por **zonas**, poderes com **Conjuração**, **Pontos Especiais** e **Variantes**.

## Estrutura do repositório

| Pasta | Conteúdo |
|---|---|
| [`docs/livro/`](docs/livro/README.md) | Livro de regras reformatado em Markdown, um arquivo por capítulo |
| [`docs/ficha/ficha.html`](docs/ficha/ficha.html) | Ficha imprimível (A4, 3 páginas). Abra no navegador → Imprimir → Salvar como PDF |
| [`docs/pendencias.md`](docs/pendencias.md) | Decisões de regra já tomadas e contradições ainda em aberto |
| [`data/`](data/) | Regras em JSON (lido pelo TTS): sistema, aptidões, habilidades, condições, palavras-chave, tipos de dano, equipamentos, tabelas |
| [`vtt/`](vtt/) | Protótipo da mesa virtual (HTML + CSS + JavaScript puro, sem instalação) |
| [`servidor.py`](servidor.py) | Servidor da mesa: serve o TTS e sincroniza a mesa entre os jogadores (só biblioteca padrão do Python) |
| [`gerador.py`](gerador.py) | Ponte entre a mesa e o gerador de imagens local (ComfyUI) |
| [`tools/`](tools/) | Scripts de manutenção: `extrair_habilidades.py` (livro → `data/habilidades.json`), `equipamentos.py` (valida armas/armaduras pelos pontos de criação e regenera a tabela do livro) `testar_servidor.py` (testes do servidor), `rodar_testes.py` (roda **todos** os testes, inclusive os do navegador, sem abrir janela) e `navegador.py` (Edge/Chrome sem tela, para testes e capturas) |
| [`android/`](android/) | App Android (WebView da mesa + tela de conexão), montado por `tools/montar_apk.py` |
| [`original/`](original/) | Arquivos originais (livro `.docx` V4 e ficha antiga em PDF) |

## Como rodar o TTS

Precisa apenas de Python 3 e de um navegador (nada para instalar com `pip`).

```sh
./serve.sh            # Linux/macOS  (ou: python3 servidor.py)
serve.bat             # Windows      (ou: python servidor.py)
jogar-online.bat      # Windows, com link pela internet (ou: python servidor.py --online)
```

Abra **http://localhost:8000/vtt/**. Na primeira vez, uma mesa de exemplo é criada.
Testes: **/vtt/tests/** (regras e sincronização) e **/vtt/tests/multiplayer.html** (duas mesas abertas conversando);
o servidor tem os seus em `python tools/testar_servidor.py` e o gerador/biblioteca em `python tools/testar_gerador.py` (com um ComfyUI de mentira).
Para rodar tudo de uma vez (inclusive os do navegador, com o Edge sem tela): `python tools/rodar_testes.py`.

> Abrir o `index.html` direto pelo arquivo (`file://`) não funciona: o navegador bloqueia o carregamento dos módulos e dos JSON.
> Servido por `python -m http.server`, o TTS funciona como antes, só neste navegador (sem multiplayer).

## App no PC e no celular

O Omni também funciona como **aplicativo**, para criar e mestrar mesas de qualquer aparelho.

- **PC:** dois cliques em **`abrir-omni.bat`** (Linux/macOS: `./abrir-omni.sh`). Ele liga o servidor, se ainda não estiver ligado, e abre a tela de início numa janela própria. Para ter um atalho com ícone na área de trabalho, rode `powershell -ExecutionPolicy Bypass -File tools\criar-atalho.ps1`. Com `-ComWindows`, o servidor também liga junto com o Windows. Pelo Edge/Chrome também dá para **instalar** o app (botão ⤓ Instalar app no menu da tela de início).
- **Tela de início** (`/vtt/inicio.html`): seções **Início** (continuar a última campanha, próxima sessão, personagens), **Campanhas** (capa, quem está conectado; criar, mestrar, convidar, agendar, arquivar — o arquivo vai para `mesas/arquivadas/`), **Personagens** (as fichas em todas as campanhas; um toque abre a ficha na mesa), **Agenda** (o mestre marca as sessões; todos veem e podem pôr no calendário com o arquivo `.ics`), **Livro de regras** (com sumário e busca) e **Aparelhos e app** (endereços para outros aparelhos, app Android). O jogador vê só as campanhas em que entrou e as fichas dele.
- **Chave do servidor:** fica em `mesas/servidor.local.json` e aparece no terminal e em Aparelhos e app, no PC. Ela vale como chave de mestre em **todas** as mesas. Em outro aparelho, abra o **link de conexão do mestre** (Aparelhos e app), que já traz a chave, ou cole a chave. Não passe a chave aos jogadores.
- **Android:** `python tools/montar_apk.py` monta o `dist/omni.apk` (~50 KB). Na primeira vez ele baixa o JDK e as ferramentas do Android, ~330 MB, para `~/Omni-Android`. Para instalar, toque em **⤓ Baixar omni.apk** em Aparelhos e app, pelo celular. O app pede o endereço do servidor (ou o link de conexão/convite), lembra dos servidores recentes e envia arquivos (retratos, mapas, músicas) pelo seletor do Android.
- **De qualquer lugar:** instale o [Tailscale](https://tailscale.com/) (grátis) no PC e no celular, com a mesma conta. O endereço do Tailscale aparece em Aparelhos e app e **não muda**. O link do túnel (`jogar-online.bat`) muda a cada vez que o servidor abre, então serve melhor para os jogadores.
- **No celular**, a mesa tem uma barra embaixo para alternar Mapa, Fichas e Registro. Um ponto avisa mensagem nova, e as fichas abrem em tela cheia.

## Jogar online com os amigos

**Uma vez só:** instale o túnel gratuito do Cloudflare (no Windows, no PowerShell):

```
winget install --id Cloudflare.cloudflared
```

**A cada sessão:**

1. Dê dois cliques em **`jogar-online.bat`** (Linux/macOS: `./jogar-online.sh`). A janela mostra `>>> Link para os amigos: https://….trycloudflare.com/vtt/?mesa=principal`.
2. Abra `http://localhost:8000/vtt/` — quem abre pelo **localhost** é o **mestre** (👑 no topo).
3. Mande o link 🌐 para os amigos (ele também aparece no botão da mesa, no canto superior direito). Quem entra por ele é **jogador**.
4. Para dar uma ficha a um jogador: 🔑 na lista de fichas → marque o nome dele. Os jogadores aparecem ali depois de entrarem uma vez.

O link muda a cada vez que o servidor abre. Sem o cloudflared, `serve.bat` funciona na **mesma rede** (Wi-Fi/cabo) com o link `http://192.168.x.x:8000/…` do convite — no Windows, permita o Python no firewall quando ele perguntar. Para um grupo fixo também dá para usar o [Tailscale](https://tailscale.com/).

### Mestre × jogador

| | Mestre | Jogador |
|---|---|---|
| Fichas | todas | edita as suas (🔑); vê as de personagens de outros só para leitura; NPCs ficam fechados (o mestre pode liberar) |
| Mapa | todas as cenas; tokens ocultos aparecem translúcidos | só a cena ativa; não recebe tokens ocultos; move só os próprios tokens |
| Vida de quem não é seu | número | estimativa (Ileso, Ferido, Muito ferido…) |
| Chat | vê tudo | não recebe sussurros alheios nem rolagens secretas |
| Combate, cenas, regras, NPCs | controla | — |

- **O servidor confere tudo**: cada jogador só recebe a sua vista da mesa e cada mudança que ele manda é checada (não adianta trapacear pelo console).
- **Chat**: `/s Nome mensagem` (sussurro), `/m mensagem` (só o mestre), `/gr 2d10` (rolagem secreta). No diálogo de rolagem, “Quem vê: Só o mestre”.
- **Ocultar**: no menu do token, 👁 Ocultar esconde o token; no 🔑, “Oculto” esconde a ficha e todos os tokens dela (emboscadas).
- **Co-mestre**: o botão da mesa tem um “link de co-mestre” (com uma chave secreta). **Ver como jogador**: o mesmo botão abre uma aba com a visão dos jogadores.
- **Mesas separadas**: `?mesa=nome` no endereço (ex.: uma por campanha). Cada uma fica salva em `mesas/<nome>.json` (fora do git).
- **Mesa nova**: o TTS oferece usar a mesa que você já tinha salva no navegador (modo local); senão, começa com o exemplo. Um jogador que chega antes do mestre espera ele abrir.
- Só as pastas `vtt/`, `data/` e `docs/` são servidas (o resto do repositório não fica exposto), e o HTML das mensagens é filtrado (nada de scripts vindos de outros jogadores).

## Biblioteca e gerador de imagens

- **Biblioteca** (aba comum a todos): imagens, personagens, músicas e PDFs. Cada um envia o que quiser e mexe no que é seu; o mestre mexe em tudo e decide o que os jogadores veem. Os arquivos ficam em `mesas/arquivos/<mesa>/` (a mesa guarda só o endereço, então mapas e retratos não pesam na sincronização).
- **Criação de token** (Biblioteca › Personagens): a ilustração recortada em círculo ou quadrado, com borda metálica (simples, dupla ou ornamentada, em 9 cores). Vai para a biblioteca e pode ser aplicada direto numa ficha.
- **Música**: o mestre toca uma música da biblioteca para todos (todos ouvem o mesmo trecho); cada um tem o próprio volume no ♪ do topo.
- **Gerador de imagens** (aba só do mestre), local, no PC do mestre:

| Modo | Modelo | Tempo (RTX 3060 12 GB) |
|---|---|---|
| Cenário: vista | SDXL — DreamShaper XL Lightning | ~10–20 s (a 1ª ~30 s) |
| Cenário: mapa de batalha (de cima) | SDXL + LoRA *DnD Battlemaps* (30 passos) | ~45 s |
| Cenário: cidade vista de cima | SDXL + LoRA *TopDownVillageMap* | ~20 s |
| Personagem (corpo inteiro ou busto, com refinamento) | SDXL — DreamShaper XL Lightning | ~20–45 s |
| Cenário e personagem: cite `@Nome` de personagens da biblioteca (+ um cenário opcional) | Qwen-Image-Edit-2511 (lê até 3 imagens de referência) | ~3 min (a 1ª da sessão ~13 min: carrega 22 GB com 16 GB de RAM) |

  Estilos com LoRA (opcionais, para qualquer modo SDXL): **Retrato de RPG** (*NPC/DND Portrait XL*), **Ilustração de livro de RPG** (*D&D Art Style XL*) e **Fantasia épica**. Os LoRAs foram escolhidos comparando lado a lado com o modelo puro; todos permitem usar as imagens, inclusive para vender.

  O texto pode ser escrito em português: um glossário (`data/gerador.json`) traduz para o SDXL, e o Qwen entende português. A calibração (tamanhos, passos, textos-base, estilos) fica toda em `data/gerador.json`. As imagens geradas chegam **ocultas** na biblioteca.

**Instalar o gerador** (uma vez; ~37 GB em `C:\Users\<você>\Omni-Gerador`; precisa de placa NVIDIA com 12 GB):

```
powershell -ExecutionPolicy Bypass -File tools\instalar-gerador.ps1
```

Os **LoRAs** vêm do Civitai, que só libera download com uma chave de API (conta grátis › Account Settings › API Keys). A chave fica em `gerador.local.json`, fora do git:

```
python toolsaixar_loras.py --chave SUA_CHAVE
```

Sem eles o gerador funciona igual, só que sem esses estilos (a aba avisa).

Depois, na aba **✨ Gerador de imagens**: **Ligar gerador** (abre o ComfyUI sem janela; ~20 s) e **Desligar** quando quiser liberar a memória. O registro do ComfyUI fica em `mesas/comfyui.log`.

### Como a sincronização funciona

Toda mudança passa por `store.update()`. O cliente compara o estado com a última versão enviada (`vtt/js/core/sync-ops.js`) e manda só as diferenças por `POST`; listas com `id` (fichas, tokens, chat) são comparadas pelo identificador, para duas pessoas poderem adicionar coisas ao mesmo tempo. O servidor define a ordem, guarda o estado e repassa as mudanças a todos por Server-Sent Events; cada cliente reaplica por cima as suas mudanças ainda não confirmadas (`sync-client.js`), e todos convergem para o estado do servidor. Em caso de conflito no mesmo campo, vale a última mudança recebida pelo servidor.

### O que o protótipo faz

- **Fichas** de personagens e NPCs com todas as estatísticas derivadas calculadas (Vida, Sanidade, Pontos de Tempo, Evasão, Resistências, Pontos Especiais, Conjuração, Slots, Pontos Heroicos, nível e categoria pelos pontos de progressão) e avisos de limite por categoria.
- **Rolagens** de Teste e Disputa: dado pelo domínio, ND/NS, aptidão (inclusive parcial e teste de aptidão), Maestria distribuída automaticamente, Manuseio, Vantagem/Desvantagem, dados Extra, penalidades automáticas de cansaço e condições. No chat: **Ponto Heroico** em críticos, **Virtude** e **Falha**.
- **Ataque, bloqueio e esquiva** a partir das armas da ficha (dano = sucessos × Impacto + Brutal; ND = Evasão do alvo marcado no mapa; Desvantagem por zona em armas de Distância).
- **Ficha em formato de aplicativo**: cabeçalho fixo com vida/sanidade em barras e contadores (−/+), condições em etiquetas, e abas Ações · Atributos · Equipamento · Habilidades · Poderes · Dados e notas. No celular a janela ocupa a tela toda.
- **Aba Ações** (o livro automatizado seção a seção): ataque normal, de precisão (ND −1) e de extrema precisão (ND −2), bloqueio, esquiva, empurrão, desarmar (Antidesarme), agarrar (vira Restringido), ação improvisada, movimento (Longe, depois Distante), agir primeiro, salto, **queda** (dano por metro, teste de Destreza que reduz), **rolagem de morte**, **estabilizar** um aliado (Medicina vira maestria na próxima rolagem dele), cabeça danificada, venenos, doenças, ataques psicológicos, noite em claro, conjurar e um teste para cada aptidão e atributo. Condições entram sozinhas como Vantagem/Desvantagem quando se aplicam (Distraído em reações, Restringido em ataques, Cego em percepção, Deitado em furtividade).
- **Atalhos por personagem**: ☆ fixa uma ação na **barra de ações rápidas** do mapa (aparece com o token selecionado — ou, para o jogador, com o seu personagem — e as teclas 1–9 disparam). Sem escolha, a barra mostra os ataques, um bloqueio, esquiva, poderes e Percepção. No diálogo de rolagem, **☆ Atalho** salva uma rolagem montada à mão.
- **Catálogo** de 46 armas e 12 armaduras; armaduras equipadas aplicam absorção (valor fixo) e imobilidade.
- **Dano/cura/sanidade** com Resistência e Absorção por tipo, 50% da vida, Portas da Morte, grau de morte, Letal → Sangramento, Concentração.
- **Combate**: rodadas com duração, custo crescente de ação, Pontos Críticos, cansaço, sangramento, combustão, cicatrizes arcanas, recuperação de conjuração e rolagens de morte automáticas.
- **Cenas**: várias por mesa, cada uma com mapa, grade e tokens. Uma é a dos jogadores; o mestre pode preparar outra sem tirá-los de onde estão.
- **Mapa** com imagem de fundo, grade em blocos 2×2 e **medição em zonas** (regra do Apêndice 4.1; tokens grandes contam da borda).
- **Tokens** de 1×1 a 4×4 com barra de vida, ícones de condição, marcas de alvo, Portas da Morte e morte; menu rápido do token selecionado (vida, sanidade, condições, tamanho, ficha, dano/cura); seleção múltipla com caixa e Shift; setas movem.
- **Ping** no mapa (Alt+clique; com Shift leva a visão de todos) e **desfazer/refazer** (Ctrl+Z / Ctrl+Y).
- **Ferramentas** na paleta do mapa: régua com vários pontos (todos veem a sua medição ao vivo), desenho tipo quadro branco (livre, linha, retângulo, círculo, texto, borracha), **áreas de efeito** (círculo, quadrado, cone de 45°, linha) com tamanho em zona — Curto a Extremamente Longe, pelo limite de cima (Longe = 3 blocos) — ou livre, que destacam quem é atingido, e **névoa de guerra** (o mestre revela/cobre arrastando; o servidor não manda aos jogadores os tokens que estão no escuro).
- **Dados animados**: cada rolagem aparece rolando sobre o mapa e para nos valores do cartão (🎲 no Registro desliga).
- **Descanso** rápido, curto e prolongado. Regras opcionais ligáveis.
- **Multiplayer** por link (veja acima), com lista de quem está conectado e reconexão automática.
- Mesa salva no servidor (ou no navegador, no modo local); **Exportar/Importar** a mesa em JSON.

## Rumo ao Foundry VTT

O código já está separado como um sistema do Foundry espera:

| Aqui | No Foundry |
|---|---|
| `data/*.json` | compêndios / `CONFIG.OMNI` |
| `data/modelo-personagem.json` | `template.json` / `TypeDataModel` do Actor |
| `vtt/js/system/actor.js` → `prepareDerived()` | `Actor.prepareDerivedData()` |
| `vtt/js/system/dice.js` | subclasse de `Roll` |
| `vtt/js/system/combat.js` | `Combat` / hooks de início de rodada |
| `vtt/js/ui/sheet.js` | `ActorSheet` |

A lógica de regras (`vtt/js/system/`) não depende da interface, então poderá ser reaproveitada quase integralmente.

## Próximos passos sugeridos

1. Turno ativo destacado, diário/handouts.
2. Catálogo de magias (quando o sistema de magias estiver pronto).
3. Portar para o Foundry VTT.
