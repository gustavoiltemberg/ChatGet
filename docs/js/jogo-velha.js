// ============================================================
// JOGO DA VELHA (ONLINE PvP via Firestore) + CPU local
// ============================================================
// Fluxo Online igual ao Damas:
//   - Jogador escolhe "X" (cria sala e aguarda)
//   - Outro jogador escolhe "O" (entra na sala que está aguardando)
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
    let unsubEspera = null;

    // Online
    let meuSimbolo = null;
    let salaAtual = null;
    let oponenteNome = null;
    let meuNome = null;
    let escolhaFeita = false;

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

                <!-- ✅ Escolha de X ou O (igual Damas) -->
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

                <div class="velha-status" id="velha-status">Escolha X ou O para começar</div>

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
                resetarRodadaOnline();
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
                overlay.querySelector('#velha-escolha').style.display =
                    modo === 'pvp-online' ? 'flex' : 'none';
                overlay.querySelector('#velha-online-info').style.display =
                    modo === 'pvp-online' ? 'block' : 'none';

                sairDaSalaOnline();
                limparTabuleiro();
                escolhaFeita = false;

                if (modo === 'cpu') {
                    novaRodadaLocal();
                } else {
                    atualizarStatus('Escolha X ou O para começar');
                    overlay.querySelector('#velha-online-info').textContent =
                        'Escolha X para criar uma sala ou O para entrar em uma sala existente.';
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

        // ✅ Escolha de X ou O (Online)
        overlay.querySelectorAll('.velha-btn-esc').forEach(btn => {
            btn.addEventListener('click', () => {
                const simbolo = btn.dataset.simbolo;
                escolhaFeita = true;
                overlay.querySelector('#velha-escolha').style.display = 'none';

                if (simbolo === 'X') {
                    criarSalaOnline();
                } else {
                    entrarEmSalaDisponivel();
                }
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

        if (modo === 'pvp-online') {
            overlay.querySelector('#velha-escolha').style.display = 'flex';
            overlay.querySelector('#velha-online-info').style.display = 'block';
            overlay.querySelector('#velha-online-info').textContent =
                'Escolha X para criar uma sala ou O para entrar em uma sala existente.';
            atualizarStatus('Escolha X ou O para começar');
            jogoAtivo = false;
        } else {
            overlay.querySelector('#velha-escolha').style.display = 'none';
            overlay.querySelector('#velha-online-info').style.display = 'none';
            novaRodadaLocal();
        }
        tocarSom('entrou');
    }

    function fechar() {
        if (!overlay) return;
        sairDaSalaOnline();
        overlay.classList.remove('show');
        document.body.style.overflow = '';
    }

    // ---------- HELPER: resetar escolha visual ----------
    function voltarParaEscolha(mensagem) {
        limparTabuleiro();
        jogoAtivo = false;
        escolhaFeita = false;
        overlay.querySelector('#velha-escolha').style.display = 'flex';
        overlay.querySelector('#velha-online-info').style.display = 'block';
        overlay.querySelector('#velha-online-info').textContent =
            mensagem || 'Escolha X para criar uma sala ou O para entrar em uma sala existente.';
        atualizarStatus(mensagem ? 'Escolha X ou O novamente' : 'Escolha X ou O para começar');
    }

    // ---------- ONLINE: CRIAR SALA (X) ----------
    function criarSalaOnline() {
        if (!db || !meuUser?.id) return;
        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then(async (fs) => {
            const { collection, query, where, getDocs, doc, onSnapshot, setDoc } = fs;

            sairDaSalaOnline();
            atualizarStatus('Criando sala...');

            // ✅ Reaproveita sala própria ainda aguardando
            try {
                const q = query(
                    collection(db, "velha_partidas"),
                    where("jogadorX", "==", meuUser.id),
                    where("status", "==", "aguardando")
                );
                const snap = await getDocs(q);
                const agora = Date.now();
                const LIMITE_MS = 2 * 60 * 1000;
                const existente = snap.docs
                    .map(d => ({ id: d.id, ...d.data() }))
                    .find(s => (agora - (s.criadaEm || 0)) < LIMITE_MS);

                if (existente) {
                    salaAtual = existente.id;
                    meuSimbolo = 'X';
                    oponenteNome = null;
                    jogoAtivo = false;

                    limparTabuleiro();
                    atualizarStatus('Aguardando oponente entrar...');
                    const info = overlay.querySelector('#velha-online-info');
                    info.style.display = 'block';
                    info.textContent = 'Você é X — aguardando alguém entrar como O...';

                    unsubSala = onSnapshot(doc(db, "velha_partidas", existente.id), (snap2) => {
                        // ✅ Sala apagada/encerrada remotamente
                        if (!snap2.exists()) {
                            if (salaAtual === existente.id) {
                                sairDaSalaOnline();
                                voltarParaEscolha('Sala expirada. Escolha X para criar outra ou O para entrar em uma existente.');
                            }
                            return;
                        }
                        aplicarEstadoRemoto(snap2.data());
                    });
                    return;
                }
            } catch (_) {}

            // Cria nova sala
            const salaId = 'sala_' + meuUser.id + '_' + Date.now();
            salaAtual = salaId;
            meuSimbolo = 'X';
            oponenteNome = null;
            jogoAtivo = false;

            limparTabuleiro();
            atualizarStatus('Aguardando oponente entrar...');
            const info = overlay.querySelector('#velha-online-info');
            info.style.display = 'block';
            info.textContent = 'Você é X — aguardando alguém entrar como O...';

            setDoc(doc(db, "velha_partidas", salaId), {
                jogadorX: meuUser.id,
                jogadorXNome: meuUser.name,
                jogadorO: null,
                jogadorONome: null,
                tabuleiro: Array(9).fill(null),
                vez: 'X',
                status: 'aguardando',
                vencedor: null,
                criadaEm: Date.now()
            }).then(() => {
                unsubSala = onSnapshot(doc(db, "velha_partidas", salaId), (snap) => {
                    // ✅ Sala apagada/encerrada remotamente
                    if (!snap.exists()) {
                        if (salaAtual === salaId) {
                            sairDaSalaOnline();
                            voltarParaEscolha('Sala expirada. Escolha X para criar outra ou O para entrar em uma existente.');
                        }
                        return;
                    }
                    aplicarEstadoRemoto(snap.data());
                });
            });
        }).catch((err) => console.error('[JogoVelha] erro criar sala:', err));
    }

    // ---------- ONLINE: ENTRAR EM SALA (O) ----------
    function entrarEmSalaDisponivel() {
        if (!db || !meuUser?.id) return;

        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            const { collection, query, where, getDocs, getDoc, doc, setDoc, onSnapshot, deleteDoc } = fs;

            sairDaSalaOnline();
            atualizarStatus('Procurando sala disponível...');

            const q = query(
                collection(db, "velha_partidas"),
                where("status", "==", "aguardando")
            );

            getDocs(q).then(async (snap) => {
                const agora = Date.now();
                const LIMITE_MS = 2 * 60 * 1000;

                // ✅ Filtro de salas disponíveis (com limite de tempo)
                const disponiveis = snap.docs
                    .map(d => ({ id: d.id, ...d.data() }))
                    .filter(s =>
                        s.jogadorX &&
                        s.jogadorX !== meuUser.id &&
                        !s.jogadorO &&
                        s.status === 'aguardando' &&
                        (agora - (s.criadaEm || 0)) < LIMITE_MS
                    );

                // ✅ Limpa salas fantasmas (expiradas)
                snap.docs.forEach(d => {
                    const s = d.data();
                    if (
                        s.status === 'aguardando' &&
                        (agora - (s.criadaEm || 0)) >= LIMITE_MS
                    ) {
                        deleteDoc(doc(db, "velha_partidas", d.id)).catch(() => {});
                    }
                });

                if (disponiveis.length === 0) {
                    overlay.querySelector('#velha-online-info').textContent =
                        'Nenhuma sala disponível. Peça para alguém escolher X primeiro.';
                    atualizarStatus('Nenhuma sala disponível');
                    overlay.querySelector('#velha-escolha').style.display = 'flex';
                    escolhaFeita = false;
                    return;
                }

                // ✅ Ordena da mais recente para a mais antiga e tenta uma por uma
                disponiveis.sort((a, b) => (b.criadaEm || 0) - (a.criadaEm || 0));

                for (const sala of disponiveis) {
                    try {
                        // ✅ Verifica race condition: sala ainda está aguardando?
                        const check = await getDoc(doc(db, "velha_partidas", sala.id));
                        if (!check.exists() || check.data().status !== 'aguardando' || check.data().jogadorO) {
                            continue; // tenta a próxima
                        }

                        salaAtual = sala.id;
                        meuSimbolo = 'O';
                        oponenteNome = sala.jogadorXNome;
                        jogoAtivo = true;

                        await setDoc(doc(db, "velha_partidas", sala.id), {
                            jogadorO: meuUser.id,
                            jogadorONome: meuUser.name,
                            status: 'jogando',
                            vez: 'X'
                        }, { merge: true });

                        limparTabuleiro();
                        overlay.querySelector('#velha-online-info').textContent =
                            `Você é O — oponente: ${oponenteNome}`;
                        atualizarStatus('Aguardando jogada de X...');

                        unsubSala = onSnapshot(doc(db, "velha_partidas", sala.id), (snap2) => {
                            // ✅ Sala apagada/encerrada remotamente
                            if (!snap2.exists()) {
                                if (salaAtual === sala.id) {
                                    sairDaSalaOnline();
                                    voltarParaEscolha('A sala foi encerrada. Escolha X ou O novamente.');
                                }
                                return;
                            }
                            aplicarEstadoRemoto(snap2.data());
                        });
                        return; // entrou com sucesso
                    } catch (e) {
                        console.warn('[JogoVelha] erro ao tentar sala', sala.id, e);
                        // continua tentando a próxima
                    }
                }

                // Se chegou aqui, todas as salas falharam
                overlay.querySelector('#velha-online-info').textContent =
                    'Nenhuma sala disponível no momento. Tente novamente.';
                atualizarStatus('Nenhuma sala disponível');
                overlay.querySelector('#velha-escolha').style.display = 'flex';
                escolhaFeita = false;
            }).catch((err) => {
                console.error('[JogoVelha] erro buscar sala:', err);
                atualizarStatus('Erro ao procurar sala');
            });
        }).catch((err) => console.error('[JogoVelha] erro entrar:', err));
    }

    // ---------- SINCRONIZAÇÃO REMOTA ----------
    function aplicarEstadoRemoto(data) {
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
            atualizarStatus('Aguardando oponente entrar...');
            jogoAtivo = false;
        } else if (data.status === 'jogando') {
            jogoAtivo = true;
            jogadorAtual = data.vez;
            atualizarStatus(data.vez === meuSimbolo ? `Sua vez (${meuSimbolo})` : `Vez do oponente (${data.vez})`);
        } else if (data.status === 'finalizada') {
            jogoAtivo = false;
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
                voltarParaEscolha('A sala foi encerrada. Escolha X ou O novamente.');
            }
        }
    }

    function sairDaSalaOnline() {
        if (unsubSala) { try { unsubSala(); } catch (_) {} unsubSala = null; }
        if (unsubEspera) { try { unsubEspera(); } catch (_) {} unsubEspera = null; }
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

    // ---------- LÓGICA LOCAL (CPU) ----------
    function novaRodadaLocal() {
        limparTabuleiro();
        jogoAtivo = true;
        jogadorAtual = 'X';
        atualizarStatus();
    }

    function resetarRodadaOnline() {
        if (!db || !salaAtual) return;
        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            const { doc, updateDoc } = fs;
            updateDoc(doc(db, "velha_partidas", salaAtual), {
                tabuleiro: Array(9).fill(null),
                vez: 'X',
                status: 'jogando',
                vencedor: null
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
                updateDoc(doc(db, "velha_partidas", salaAtual), {
                    tabuleiro,
                    vez: vezFinal,
                    status: statusFinal,
                    vencedor: vencedorFinal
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