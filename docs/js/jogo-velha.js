// ============================================================
// JOGO DA VELHA (ONLINE PvP via Firestore) + CPU local
// ============================================================
// Fluxo Online:
//   - Escolher adversário
//   - Escolher X ou O para si
//   - Adversário aceita e entra como o outro símbolo
//   - A cada rodada, o início alterna entre X e O (fixo: X→O→X→O...)
//     independente de quem ganhou/empatou
//
// Modo CPU:
//   - X (humano) e O (CPU) alternam quem começa a cada rodada
// ============================================================

const JogoVelha = (() => {
    // ---------- ESTADO ----------
    let tabuleiro = Array(9).fill(null);
    let jogadorAtual = 'X';
    let jogoAtivo = false;
    let modo = 'pvp-online';
    let placar = { X: 0, O: 0, empates: 0 };
    let overlay = null;
    let celulas = [];
    let dificuldade = 'medio';

    // Firebase
    let db = null;
    let meuUser = null;
    let unsubSala = null;
    let unsubConvites = null;

    // Online
    let meuSimbolo = null;
    let salaAtual = null;
    let oponenteNome = null;
    let meuNome = null;
    let escolhaFeita = false;
    let adversarioSelecionado = null;

    // CPU — alternância de início
    let proximoInicioCPU = 'X';

    const LINHAS = [
        [0, 1, 2], [3, 4, 5], [6, 7, 8],
        [0, 3, 6], [1, 4, 7], [2, 5, 8],
        [0, 4, 8], [2, 4, 6]
    ];

    // ---------- SONS ----------
    function tocarSom(nome) {
        try {
            if (window.somAtivo === false) return;
            const audio = new Audio(`./sounds/${nome}.mp3`);
            audio.volume = 0.5;
            audio.play().catch(() => {});
        } catch (_) {}
    }

    // ---------- INICIALIZAÇÃO ----------
    function init() {
        injetarBotao();
        criarOverlay();
    }

    function injetarBotao() {
        if (document.getElementById('btn-open-velha')) return;
        const scroll = document.querySelector('.chat__header-scroll');
        if (!scroll) return;

        const btn = document.createElement('button');
        btn.id = 'btn-open-velha';
        btn.type = 'button';
        btn.className = 'btn-game';
        btn.title = 'Jogo da Velha';
        btn.setAttribute('aria-label', 'Abrir Jogo da Velha');
        btn.textContent = '#';
        btn.addEventListener('click', abrir);

        const damas = document.getElementById('btn-open-damas');
        if (damas && damas.parentNode === scroll) {
            damas.insertAdjacentElement('afterend', btn);
        } else {
            scroll.insertBefore(btn, scroll.firstChild);
        }
    }

    // ---------- OVERLAY ----------
    function criarOverlay() {
        if (document.getElementById('velha-overlay')) return;

        overlay = document.createElement('div');
        overlay.id = 'velha-overlay';
        overlay.className = 'velha-overlay';
        overlay.innerHTML = `
            <div class="velha-modal" role="dialog" aria-modal="true" aria-labelledby="velha-titulo">
                <div class="velha-header">
                    <h2 id="velha-titulo">Jogo da Velha</h2>
                    <button type="button" class="velha-close" id="velha-close" aria-label="Fechar">&times;</button>
                </div>

                <div class="velha-modos">
                    <button type="button" class="velha-modo ativo" data-modo="pvp-online">👥 2 Jogadores (Online)</button>
                    <button type="button" class="velha-modo" data-modo="cpu">🤖 vs CPU</button>
                </div>

                <div class="velha-adversarios" id="velha-adversarios" style="display:none;">
                    <div class="velha-adversarios-titulo">Escolha o adversário:</div>
                    <div class="velha-adversarios-lista" id="velha-adversarios-lista">
                        <div class="velha-adversarios-vazio">Carregando...</div>
                    </div>
                </div>

                <div class="velha-escolha" id="velha-escolha" style="display:none;">
                    <button type="button" class="velha-btn-esc velha-btn-x" data-simbolo="X">
                        <span class="velha-esc-simbolo">X</span>
                    </button>
                    <button type="button" class="velha-btn-esc velha-btn-o" data-simbolo="O">
                        <span class="velha-esc-simbolo">O</span>
                    </button>
                </div>

                <div class="velha-placar">
                    <div class="velha-placar-item velha-x">
                        <span class="velha-placar-label">X</span>
                        <span class="velha-placar-valor" id="velha-score-x">0</span>
                    </div>
                    <div class="velha-placar-item velha-empate">
                        <span class="velha-placar-label">Empates</span>
                        <span class="velha-placar-valor" id="velha-score-empate">0</span>
                    </div>
                    <div class="velha-placar-item velha-o">
                        <span class="velha-placar-label">O</span>
                        <span class="velha-placar-valor" id="velha-score-o">0</span>
                    </div>
                </div>

                <div class="velha-status" id="velha-status">Escolha um adversário</div>

                <div class="velha-tabuleiro" id="velha-tabuleiro" role="grid" aria-label="Tabuleiro">
                    ${Array.from({ length: 9 }, (_, i) =>
                        `<button type="button" class="velha-celula" data-index="${i}" role="gridcell" aria-label="Célula ${i + 1}"></button>`
                    ).join('')}
                </div>

                <div class="velha-acoes">
                    <button type="button" class="velha-btn velha-btn-reset" id="velha-reset">🔄 Reiniciar Rodada</button>
                    <button type="button" class="velha-btn velha-btn-zerar" id="velha-zerar">🧹 Zerar Placar</button>
                </div>

                <div class="velha-dificuldade" id="velha-dificuldade" style="display:none;">
                    <span>Dificuldade:</span>
                    <button type="button" class="velha-dif" data-dif="facil">Fácil</button>
                    <button type="button" class="velha-dif ativo" data-dif="medio">Médio</button>
                    <button type="button" class="velha-dif" data-dif="dificil">Difícil</button>
                </div>

                <div class="velha-online-info" id="velha-online-info" style="display:none;"></div>
            </div>
        `;
        document.body.appendChild(overlay);

        celulas = Array.from(overlay.querySelectorAll('.velha-celula'));

        overlay.querySelector('#velha-close').addEventListener('click', fechar);
        overlay.addEventListener('click', (e) => { if (e.target === overlay) fechar(); });

        celulas.forEach(cel => {
            cel.addEventListener('click', () => jogar(parseInt(cel.dataset.index, 10)));
        });

        overlay.querySelector('#velha-reset').addEventListener('click', () => {
            tocarSom('entrou');
            if (modo === 'pvp-online' && salaAtual) {
                resetarRodadaOnline();
            } else {
                novaRodadaLocal();
            }
        });

        overlay.querySelector('#velha-zerar').addEventListener('click', () => {
            placar = { X: 0, O: 0, empates: 0 };
            atualizarPlacar();
            if (modo === 'pvp-online' && salaAtual) {
                zerarPlacarOnline();
            } else {
                novaRodadaLocal();
            }
        });

        overlay.querySelectorAll('.velha-modo').forEach(btn => {
            btn.addEventListener('click', () => {
                overlay.querySelectorAll('.velha-modo').forEach(b => b.classList.remove('ativo'));
                btn.classList.add('ativo');
                modo = btn.dataset.modo;

                overlay.querySelector('#velha-dificuldade').style.display =
                    modo === 'cpu' ? 'flex' : 'none';
                overlay.querySelector('#velha-adversarios').style.display =
                    modo === 'pvp-online' ? 'block' : 'none';
                overlay.querySelector('#velha-escolha').style.display = 'none';
                overlay.querySelector('#velha-online-info').style.display =
                    modo === 'pvp-online' ? 'block' : 'none';

                sairDaSalaOnline();
                limparTabuleiro();
                escolhaFeita = false;
                adversarioSelecionado = null;
                placar = { X: 0, O: 0, empates: 0 };
                atualizarPlacar();

                if (modo === 'cpu') {
                    // ✅ Reseta a alternância ao entrar no modo CPU
                    proximoInicioCPU = 'X';
                    novaRodadaLocal();
                } else {
                    atualizarStatus('Escolha um adversário');
                    overlay.querySelector('#velha-online-info').textContent =
                        'Escolha um usuário online para desafiá-lo.';
                    carregarAdversarios();
                }
            });
        });

        overlay.querySelectorAll('.velha-dif').forEach(btn => {
            btn.addEventListener('click', () => {
                overlay.querySelectorAll('.velha-dif').forEach(b => b.classList.remove('ativo'));
                btn.classList.add('ativo');
                dificuldade = btn.dataset.dif;
                novaRodadaLocal();
            });
        });

        overlay.querySelectorAll('.velha-btn-esc').forEach(btn => {
            btn.addEventListener('click', () => {
                const simbolo = btn.dataset.simbolo;
                if (!adversarioSelecionado) {
                    atualizarStatus('Escolha primeiro um adversário');
                    return;
                }
                escolhaFeita = true;
                overlay.querySelector('#velha-escolha').style.display = 'none';
                criarSalaDesafio(adversarioSelecionado, simbolo);
            });
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && overlay.classList.contains('show')) fechar();
        });
    }

    // ---------- INTEGRAÇÃO FIREBASE ----------
    function initFirebase(database, usuario) {
        db = database;
        meuUser = usuario;
        meuNome = usuario?.name || 'Jogador';
        escutarConvites();
    }

    function escutarConvites() {
        if (!db || !meuUser?.id) return;
        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            const { collection, query, where, onSnapshot, deleteDoc } = fs;
            if (unsubConvites) unsubConvites();

            const q = query(
                collection(db, "velha_partidas"),
                where("jogadorAlvoId", "==", meuUser.id),
                where("status", "==", "aguardando")
            );

            unsubConvites = onSnapshot(q, (snap) => {
                snap.docChanges().forEach((change) => {
                    if (change.type === 'added') {
                        const sala = { id: change.doc.id, ...change.doc.data() };
                        const simboloDesafiante = sala.jogadorX ? 'X' : 'O';
                        const aceitar = confirm(
                            `${sala.jogadorXNome || sala.jogadorONome} te desafiou para o Jogo da Velha como ${simboloDesafiante}! Aceitar?`
                        );
                        if (aceitar) {
                            entrarNaSala(sala.id);
                        } else {
                            deleteDoc(change.doc.ref).catch(() => {});
                        }
                    }
                });
            });
        }).catch(() => {});
    }

    // ---------- LISTA DE ADVERSÁRIOS ONLINE ----------
    function carregarAdversarios() {
        if (!db || !meuUser?.id) return;
        const lista = overlay.querySelector('#velha-adversarios-lista');
        lista.innerHTML = '<div class="velha-adversarios-vazio">Carregando...</div>';

        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            const { collection, query, onSnapshot } = fs;

            if (window.__unsubVelhaAdv) { try { window.__unsubVelhaAdv(); } catch (_) {} }
            const q = query(collection(db, "usuarios_online"));
            window.__unsubVelhaAdv = onSnapshot(q, (snap) => {
                const agora = Date.now();
                const TIMEOUT_MS = 35000;
                const adversarios = [];
                snap.forEach((d) => {
                    const u = d.data();
                    if (!u.name) return;
                    if (u.ultimaAtividade && (agora - u.ultimaAtividade > TIMEOUT_MS)) return;
                    if (d.id === meuUser.id) return;
                    adversarios.push({ id: d.id, ...u });
                });

                lista.innerHTML = '';
                if (adversarios.length === 0) {
                    lista.innerHTML = '<div class="velha-adversarios-vazio">Nenhum outro usuário online.</div>';
                    return;
                }

                adversarios.sort((a, b) => (a.name || '').localeCompare(b.name || ''));

                adversarios.forEach((u) => {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'velha-adversario-btn';
                    btn.dataset.uid = u.id;
                    btn.textContent = (u.name || 'Anônimo').charAt(0).toUpperCase() + (u.name || '').slice(1);

                    if (adversarioSelecionado && adversarioSelecionado.id === u.id) {
                        btn.classList.add('selecionado');
                    }

                    btn.addEventListener('click', () => {
                        adversarioSelecionado = { id: u.id, name: u.name };
                        lista.querySelectorAll('.velha-adversario-btn').forEach(b => b.classList.remove('selecionado'));
                        btn.classList.add('selecionado');
                        overlay.querySelector('#velha-escolha').style.display = 'flex';
                        atualizarStatus(`Desafiar ${btn.textContent} — escolha X ou O`);
                    });

                    lista.appendChild(btn);
                });
            });
        }).catch(() => {});
    }

    // ---------- ABRIR / FECHAR ----------
    function abrir() {
        if (!overlay) criarOverlay();
        overlay.classList.add('show');
        document.body.style.overflow = 'hidden';

        if (!db || !meuUser?.id) {
            overlay.querySelector('#velha-status').textContent = 'Faça login para jogar';
            return;
        }

        sairDaSalaOnline();
        limparTabuleiro();
        escolhaFeita = false;
        adversarioSelecionado = null;
        placar = { X: 0, O: 0, empates: 0 };
        atualizarPlacar();

        if (modo === 'pvp-online') {
            overlay.querySelector('#velha-adversarios').style.display = 'block';
            overlay.querySelector('#velha-escolha').style.display = 'none';
            overlay.querySelector('#velha-online-info').style.display = 'block';
            overlay.querySelector('#velha-online-info').textContent =
                'Escolha um usuário online para desafiá-lo.';
            atualizarStatus('Escolha um adversário');
            jogoAtivo = false;
            carregarAdversarios();
        } else {
            overlay.querySelector('#velha-adversarios').style.display = 'none';
            overlay.querySelector('#velha-escolha').style.display = 'none';
            overlay.querySelector('#velha-online-info').style.display = 'none';
            // ✅ Ao abrir no modo CPU, reseta a alternância
            proximoInicioCPU = 'X';
            novaRodadaLocal();
        }
        tocarSom('entrou');
    }

    function fechar() {
        if (!overlay) return;
        sairDaSalaOnline();
        if (window.__unsubVelhaAdv) { try { window.__unsubVelhaAdv(); } catch (_) {} window.__unsubVelhaAdv = null; }
        overlay.classList.remove('show');
        document.body.style.overflow = '';
    }

    // ---------- CRIAR DESAFIO DIRETO ----------
    function criarSalaDesafio(alvo, simboloEscolhido) {
        if (!db || !meuUser?.id || !alvo?.id) return;
        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            const { doc, setDoc, onSnapshot } = fs;

            sairDaSalaOnline();
            atualizarStatus('Enviando desafio...');

            const salaId = 'sala_' + meuUser.id + '_' + Date.now();
            salaAtual = salaId;
            meuSimbolo = simboloEscolhido;
            oponenteNome = alvo.name;
            jogoAtivo = false;
            placar = { X: 0, O: 0, empates: 0 };
            atualizarPlacar();

            limparTabuleiro();
            const info = overlay.querySelector('#velha-online-info');
            info.style.display = 'block';
            info.textContent = `Desafio enviado para ${alvo.name}. Aguardando aceite...`;
            atualizarStatus(`Aguardando ${alvo.name} aceitar...`);

            const dadosSala = {
                jogadorX: simboloEscolhido === 'X' ? meuUser.id : null,
                jogadorXNome: simboloEscolhido === 'X' ? meuUser.name : null,
                jogadorO: simboloEscolhido === 'O' ? meuUser.id : null,
                jogadorONome: simboloEscolhido === 'O' ? meuUser.name : null,
                jogadorAlvoId: alvo.id,
                jogadorAlvoNome: alvo.name,
                tabuleiro: Array(9).fill(null),
                vez: 'X',
                iniciador: 'X',          // ✅ registra quem começa a rodada
                status: 'aguardando',
                vencedor: null,
                placar: { X: 0, O: 0, empates: 0 },
                criadaEm: Date.now(),
                criadaPor: meuUser.id
            };

            setDoc(doc(db, "velha_partidas", salaId), dadosSala).then(() => {
                unsubSala = onSnapshot(doc(db, "velha_partidas", salaId), (snap) => {
                    if (!snap.exists()) {
                        if (salaAtual === salaId) {
                            sairDaSalaOnline();
                            voltarParaAdversarios('Desafio recusado ou expirado.');
                        }
                        return;
                    }
                    aplicarEstadoRemoto(snap.data());
                });
            });
        }).catch((err) => console.error('[JogoVelha] erro criar desafio:', err));
    }

    // ---------- ACEITAR DESAFIO (entrar na sala) ----------
    function entrarNaSala(salaId) {
        if (!db || !meuUser?.id) return;
        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            const { doc, getDoc, setDoc, onSnapshot } = fs;

            getDoc(doc(db, "velha_partidas", salaId)).then(async (snap) => {
                if (!snap.exists()) return;
                const data = snap.data();

                const xOcupado = !!data.jogadorX;
                const oOcupado = !!data.jogadorO;

                let meuSimboloNaSala;
                if (xOcupado && !oOcupado) {
                    meuSimboloNaSala = 'O';
                } else if (!xOcupado && oOcupado) {
                    meuSimboloNaSala = 'X';
                } else {
                    alert('Esta sala já está cheia.');
                    return;
                }

                const iniciadorSala = data.iniciador || 'X';
                const atualizacao = {
                    status: 'jogando',
                    vez: iniciadorSala,       // ✅ primeira rodada: quem é o iniciador
                    iniciador: iniciadorSala   // ✅ preserva o iniciador
                };
                if (meuSimboloNaSala === 'X') {
                    atualizacao.jogadorX = meuUser.id;
                    atualizacao.jogadorXNome = meuUser.name;
                } else {
                    atualizacao.jogadorO = meuUser.id;
                    atualizacao.jogadorONome = meuUser.name;
                }

                await setDoc(doc(db, "velha_partidas", salaId), atualizacao, { merge: true });

                salaAtual = salaId;
                meuSimbolo = meuSimboloNaSala;
                oponenteNome = meuSimboloNaSala === 'X' ? data.jogadorONome : data.jogadorXNome;
                jogoAtivo = true;

                if (!overlay) criarOverlay();
                overlay.classList.add('show');
                document.body.style.overflow = 'hidden';
                overlay.querySelectorAll('.velha-modo').forEach(b => {
                    b.classList.toggle('ativo', b.dataset.modo === 'pvp-online');
                });
                overlay.querySelector('#velha-dificuldade').style.display = 'none';
                overlay.querySelector('#velha-adversarios').style.display = 'none';
                overlay.querySelector('#velha-escolha').style.display = 'none';
                const info = overlay.querySelector('#velha-online-info');
                info.style.display = 'block';
                info.textContent = `Você é ${meuSimbolo} — oponente: ${oponenteNome}`;

                limparTabuleiro();
                atualizarStatus(`Sua vez (${meuSimbolo})`);

                unsubSala = onSnapshot(doc(db, "velha_partidas", salaId), (snap2) => {
                    if (!snap2.exists()) return;
                    aplicarEstadoRemoto(snap2.data());
                });
            });
        }).catch((err) => console.error('[JogoVelha] erro entrar na sala:', err));
    }

    // ---------- SINCRONIZAÇÃO REMOTA ----------
    function aplicarEstadoRemoto(data) {
        if (data.placar) {
            placar = {
                X: data.placar.X || 0,
                O: data.placar.O || 0,
                empates: data.placar.empates || 0
            };
            atualizarPlacar();
        }

        tabuleiro = data.tabuleiro || Array(9).fill(null);
        celulas.forEach((cel, i) => {
            const val = tabuleiro[i];
            cel.textContent = val || '';
            cel.classList.toggle('velha-x', val === 'X');
            cel.classList.toggle('velha-o', val === 'O');
            cel.classList.remove('velha-win');
            cel.disabled = !!val || data.status !== 'jogando' || data.vez !== meuSimbolo;
        });

        if (data.jogadorXNome && data.jogadorONome) {
            oponenteNome = meuSimbolo === 'X' ? data.jogadorONome : data.jogadorXNome;
            const info = overlay.querySelector('#velha-online-info');
            info.textContent = `Você é ${meuSimbolo} — oponente: ${oponenteNome}`;
        }

        if (data.status === 'aguardando') {
            atualizarStatus('Aguardando oponente aceitar...');
            jogoAtivo = false;
        } else if (data.status === 'jogando') {
            jogoAtivo = true;
            jogadorAtual = data.vez;

            overlay.querySelector('#velha-adversarios').style.display = 'none';
            overlay.querySelector('#velha-escolha').style.display = 'none';

            atualizarStatus(data.vez === meuSimbolo ? `Sua vez (${meuSimbolo})` : `Vez do oponente (${data.vez})`);
        } else if (data.status === 'finalizada') {
            jogoAtivo = false;

            overlay.querySelector('#velha-adversarios').style.display = 'none';
            overlay.querySelector('#velha-escolha').style.display = 'none';

            if (data.vencedor === 'empate') {
                atualizarStatus('🤝 Empate!');
            } else {
                atualizarStatus(`🏆 ${data.vencedor} venceu!`);
                const v = verificarVencedorEstado(tabuleiro);
                if (v) {
                    const linha = LINHAS.find(([a, b, c]) =>
                        tabuleiro[a] === v && tabuleiro[b] === v && tabuleiro[c] === v
                    );
                    if (linha) linha.forEach(i => celulas[i].classList.add('velha-win'));
                }
            }
        } else if (data.status === 'encerrada') {
            jogoAtivo = false;
            if (salaAtual) {
                sairDaSalaOnline();
                voltarParaAdversarios('A sala foi encerrada.');
            }
        }
    }

    function sairDaSalaOnline() {
        if (unsubSala) { try { unsubSala(); } catch (_) {} unsubSala = null; }
        if (salaAtual && db) {
            import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
                const { doc, updateDoc } = fs;
                updateDoc(doc(db, "velha_partidas", salaAtual), {
                    status: 'encerrada'
                }).catch(() => {});
            }).catch(() => {});
        }
        salaAtual = null;
        meuSimbolo = null;
        oponenteNome = null;
    }

    function voltarParaAdversarios(mensagem) {
        limparTabuleiro();
        jogoAtivo = false;
        escolhaFeita = false;
        adversarioSelecionado = null;
        overlay.querySelector('#velha-adversarios').style.display = 'block';
        overlay.querySelector('#velha-escolha').style.display = 'none';
        overlay.querySelector('#velha-online-info').style.display = 'block';
        overlay.querySelector('#velha-online-info').textContent = mensagem || 'Escolha um usuário online para desafiá-lo.';
        atualizarStatus(mensagem ? 'Escolha um adversário novamente' : 'Escolha um adversário');
        carregarAdversarios();
    }

    // ---------- LÓGICA LOCAL (CPU) COM ALTERNÂNCIA ----------
    function novaRodadaLocal() {
        limparTabuleiro();
        jogoAtivo = true;
        jogadorAtual = proximoInicioCPU; // ✅ usa o próximo iniciante (alternado)

        // Alterna para a próxima rodada
        proximoInicioCPU = proximoInicioCPU === 'X' ? 'O' : 'X';

        atualizarStatus();

        // Se a CPU começar (O), dispara a jogada dela
        if (jogadorAtual === 'O' && modo === 'cpu') {
            setTimeout(jogadaCPU, 450);
        }
    }

    // ---------- RESET ONLINE COM ALTERNÂNCIA X→O FIXA (transação) ----------
    function resetarRodadaOnline() {
        if (!db || !salaAtual) return;
        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            const { doc, runTransaction } = fs;
            runTransaction(db, async (tx) => {
                const ref = doc(db, "velha_partidas", salaAtual);
                const snap = await tx.get(ref);
                if (!snap.exists()) return;

                const data = snap.data();

                // Só alterna se a rodada estiver finalizada.
                // Evita reset duplo quando os dois jogadores clicam ao mesmo tempo.
                if (data.status !== 'finalizada') return;

                // Alternância fixa: X → O → X → O... independente do resultado
                const iniciadorAnterior = data.iniciador || 'X';
                const proximoInicio = iniciadorAnterior === 'X' ? 'O' : 'X';

                tx.update(ref, {
                    tabuleiro: Array(9).fill(null),
                    vez: proximoInicio,
                    iniciador: proximoInicio,   // ✅ registra o novo iniciador
                    status: 'jogando',
                    vencedor: null
                });
            }).catch(() => {});
        }).catch(() => {});
    }

    function zerarPlacarOnline() {
        if (!db || !salaAtual) return;
        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            const { doc, runTransaction } = fs;
            runTransaction(db, async (tx) => {
                const ref = doc(db, "velha_partidas", salaAtual);
                const snap = await tx.get(ref);
                if (!snap.exists()) return;

                const data = snap.data();

                // Só alterna se a rodada estiver finalizada.
                if (data.status !== 'finalizada') return;

                // Alternância fixa: X → O → X → O...
                const iniciadorAnterior = data.iniciador || 'X';
                const proximoInicio = iniciadorAnterior === 'X' ? 'O' : 'X';

                tx.update(ref, {
                    tabuleiro: Array(9).fill(null),
                    vez: proximoInicio,
                    iniciador: proximoInicio,   // ✅
                    status: 'jogando',
                    vencedor: null,
                    placar: { X: 0, O: 0, empates: 0 }
                });
            }).catch(() => {});
        }).catch(() => {});
    }

    function limparTabuleiro() {
        tabuleiro = Array(9).fill(null);
        celulas.forEach(cel => {
            cel.textContent = '';
            cel.classList.remove('velha-x', 'velha-o', 'velha-win');
            cel.disabled = false;
        });
    }

    function jogar(index) {
        if (!jogoAtivo || tabuleiro[index] !== null) return;
        if (modo === 'pvp-online' && jogadorAtual !== meuSimbolo) return;

        tabuleiro[index] = jogadorAtual;
        renderizarCelula(index, jogadorAtual);
        tocarSom('saiu');

        const vencedor = verificarVencedor();
        let statusFinal = 'jogando';
        let vencedorFinal = null;
        let vezFinal = jogadorAtual === 'X' ? 'O' : 'X';

        if (vencedor) {
            statusFinal = 'finalizada';
            vencedorFinal = vencedor.jogador;
            jogoAtivo = false;
            celulas.forEach(c => c.disabled = true);
            vencedor.linha.forEach(i => celulas[i].classList.add('velha-win'));
            placar[vencedor.jogador]++;
            atualizarPlacar();
            atualizarStatus(`🏆 ${vencedor.jogador} venceu!`);
            tocarSom('mensagem');
        } else if (tabuleiro.every(c => c !== null)) {
            statusFinal = 'finalizada';
            vencedorFinal = 'empate';
            jogoAtivo = false;
            celulas.forEach(c => c.disabled = true);
            placar.empates++;
            atualizarPlacar();
            atualizarStatus('🤝 Empate!');
            tocarSom('mensagem');
        } else {
            jogadorAtual = vezFinal;
            atualizarStatus();
        }

        if (modo === 'pvp-online' && salaAtual && db) {
            import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
                const { doc, updateDoc } = fs;
                // ⚠️ NÃO toca em `iniciador` — ele é a fonte de verdade da alternância
                updateDoc(doc(db, "velha_partidas", salaAtual), {
                    tabuleiro,
                    vez: vezFinal,
                    status: statusFinal,
                    vencedor: vencedorFinal,
                    placar
                }).catch(() => {});
            }).catch(() => {});
        }

        if (modo === 'cpu' && jogadorAtual === 'O' && jogoAtivo) {
            setTimeout(jogadaCPU, 450);
        }
    }

    function renderizarCelula(index, jogador) {
        const cel = celulas[index];
        cel.textContent = jogador;
        cel.classList.add(jogador === 'X' ? 'velha-x' : 'velha-o');
        cel.disabled = true;
    }

    function verificarVencedor() {
        for (const linha of LINHAS) {
            const [a, b, c] = linha;
            if (tabuleiro[a] && tabuleiro[a] === tabuleiro[b] && tabuleiro[a] === tabuleiro[c]) {
                return { jogador: tabuleiro[a], linha };
            }
        }
        return null;
    }

    function verificarVencedorEstado(estado) {
        for (const [a, b, c] of LINHAS) {
            if (estado[a] && estado[a] === estado[b] && estado[a] === estado[c]) return estado[a];
        }
        return null;
    }

    function atualizarStatus(texto) {
        const el = overlay.querySelector('#velha-status');
        if (texto) {
            el.textContent = texto;
            el.className = 'velha-status';
        } else {
            el.textContent = `Vez de ${jogadorAtual}`;
            el.className = 'velha-status ' + (jogadorAtual === 'X' ? 'vez-x' : 'vez-o');
        }
    }

    function atualizarPlacar() {
        overlay.querySelector('#velha-score-x').textContent = placar.X;
        overlay.querySelector('#velha-score-o').textContent = placar.O;
        overlay.querySelector('#velha-score-empate').textContent = placar.empates;
    }

    // ---------- CPU ----------
    function jogadaCPU() {
        if (!jogoAtivo) return;
        const vazias = tabuleiro.map((v, i) => (v === null ? i : null)).filter(i => i !== null);
        if (vazias.length === 0) return;

        let escolha;
        if (dificuldade === 'facil') {
            escolha = vazias[Math.floor(Math.random() * vazias.length)];
        } else if (dificuldade === 'medio') {
            escolha = Math.random() < 0.5
                ? (melhorJogada('O') ?? vazias[Math.floor(Math.random() * vazias.length)])
                : vazias[Math.floor(Math.random() * vazias.length)];
        } else {
            escolha = melhorJogada('O') ?? vazias[0];
        }
        jogar(escolha);
    }

    function melhorJogada(jogador) {
        let melhorScore = -Infinity, melhorIndex = null;
        for (let i = 0; i < 9; i++) {
            if (tabuleiro[i] !== null) continue;
            tabuleiro[i] = jogador;
            const score = minimax(tabuleiro, 0, false);
            tabuleiro[i] = null;
            if (score > melhorScore) { melhorScore = score; melhorIndex = i; }
        }
        return melhorIndex;
    }

    function minimax(estado, profundidade, isMaximizando) {
        const vencedor = verificarVencedorEstado(estado);
        if (vencedor === 'O') return 10 - profundidade;
        if (vencedor === 'X') return profundidade - 10;
        if (estado.every(c => c !== null)) return 0;

        if (isMaximizando) {
            let melhor = -Infinity;
            for (let i = 0; i < 9; i++) {
                if (estado[i] !== null) continue;
                estado[i] = 'O';
                melhor = Math.max(melhor, minimax(estado, profundidade + 1, false));
                estado[i] = null;
            }
            return melhor;
        } else {
            let melhor = Infinity;
            for (let i = 0; i < 9; i++) {
                if (estado[i] !== null) continue;
                estado[i] = 'X';
                melhor = Math.min(melhor, minimax(estado, profundidade + 1, true));
                estado[i] = null;
            }
            return melhor;
        }
    }

    // ---------- API PÚBLICA ----------
    return { init, abrir, fechar, initFirebase };
})();

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => JogoVelha.init());
} else {
    JogoVelha.init();
}

window.JogoVelha = JogoVelha;