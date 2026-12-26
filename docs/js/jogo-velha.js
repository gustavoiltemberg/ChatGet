// ============================================================
// JOGO DA VELHA (Online PvP via Firestore) + CPU local
// + PiP arrastável
// + Notificações de encerramento (fechar X, trocar modo, sair/F5)
// ============================================================
const JogoVelha = (() => {
    // ---------- ESTADO ----------
    let tabuleiro = Array(9).fill(null);
    let jogadorAtual = 'X';
    let jogoAtivo = false;
    let rodadaFinalizada = false;
    let modo = 'pvp-online';
    let placar = { X: 0, O: 0, empates: 0 };
    let overlay = null;
    let celulas = [];
    let dificuldade = 'medio';

    // Firebase
    let db = null;
    let meuUser = null;
    let fsMod = null; // ✅ Cache síncrono das funções do Firestore
    let unsubSala = null;
    let unsubConvites = null;

    // Online
    let meuSimbolo = null;
    let salaAtual = null;
    let statusSalaAtual = null;
    let oponenteNome = null;
    let meuNome = null;
    let escolhaFeita = false;
    let adversarioSelecionado = null;

    // CPU — alternância de início
    let proximoInicioCPU = 'X';

    // PiP
    let modoPipVelha = false;

    // Voto de reset (mútuo)
    let resetVotoLocal = false;
    let resetVotoOponente = false;

    // Controle de convites
    const convitesProcessados = new Set();
    let conviteTimeoutId = null;
    let salaEncerradaTimeoutId = null;

    const FIRESTORE_URL = "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

    const LINHAS = [
        [0, 1, 2], [3, 4, 5], [6, 7, 8],
        [0, 3, 6], [1, 4, 7], [2, 5, 8],
        [0, 4, 8], [2, 4, 6]
    ];

    const formatarNome = (nome) => {
        if (!nome) return 'Oponente';
        return nome.charAt(0).toUpperCase() + nome.slice(1).toLowerCase();
    };

    // ---------- SONS (WEB AUDIO API) ----------
    let audioCtxVelha = null;

    function tocarSom(tipo) {
        try {
            if (window.somAtivado === false) return;

            if (!audioCtxVelha) {
                const AudioCtx = window.AudioContext || window.webkitAudioContext;
                audioCtxVelha = new AudioCtx();
            }
            if (audioCtxVelha.state === 'suspended') {
                audioCtxVelha.resume();
            }

            const agora = audioCtxVelha.currentTime;

            if (tipo === 'jogadaX') {
                const osc = audioCtxVelha.createOscillator();
                const gain = audioCtxVelha.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(520, agora);
                osc.frequency.exponentialRampToValueAtTime(680, agora + 0.07);
                gain.gain.setValueAtTime(0.22, agora);
                gain.gain.exponentialRampToValueAtTime(0.001, agora + 0.08);
                osc.connect(gain);
                gain.connect(audioCtxVelha.destination);
                osc.start(agora);
                osc.stop(agora + 0.08);
            }
            else if (tipo === 'jogadaO') {
                const osc = audioCtxVelha.createOscillator();
                const gain = audioCtxVelha.createGain();
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(390, agora);
                osc.frequency.exponentialRampToValueAtTime(290, agora + 0.08);
                gain.gain.setValueAtTime(0.24, agora);
                gain.gain.exponentialRampToValueAtTime(0.001, agora + 0.09);
                osc.connect(gain);
                gain.connect(audioCtxVelha.destination);
                osc.start(agora);
                osc.stop(agora + 0.09);
            }
            else if (tipo === 'vitoria') {
                const notas = [523.25, 659.25, 783.99, 1046.5];
                notas.forEach((freq, i) => {
                    const osc = audioCtxVelha.createOscillator();
                    const gain = audioCtxVelha.createGain();
                    osc.type = 'triangle';
                    osc.frequency.setValueAtTime(freq, agora + i * 0.08);
                    gain.gain.setValueAtTime(0.24, agora + i * 0.08);
                    gain.gain.exponentialRampToValueAtTime(0.001, agora + i * 0.08 + 0.25);
                    osc.connect(gain);
                    gain.connect(audioCtxVelha.destination);
                    osc.start(agora + i * 0.08);
                    osc.stop(agora + i * 0.08 + 0.25);
                });
            }
            else if (tipo === 'derrota') {
                const notas = [392.0, 349.23, 311.13, 261.63];
                notas.forEach((freq, i) => {
                    const osc = audioCtxVelha.createOscillator();
                    const gain = audioCtxVelha.createGain();
                    osc.type = 'sawtooth';
                    osc.frequency.setValueAtTime(freq, agora + i * 0.11);
                    gain.gain.setValueAtTime(0.12, agora + i * 0.11);
                    gain.gain.exponentialRampToValueAtTime(0.001, agora + i * 0.11 + 0.24);
                    osc.connect(gain);
                    gain.connect(audioCtxVelha.destination);
                    osc.start(agora + i * 0.11);
                    osc.stop(agora + i * 0.11 + 0.24);
                });
            }
            else if (tipo === 'empate') {
                const notas = new Array(440, 440);
                notas.forEach((freq, i) => {
                    const osc = audioCtxVelha.createOscillator();
                    const gain = audioCtxVelha.createGain();
                    osc.type = 'sine';
                    osc.frequency.setValueAtTime(freq, agora + i * 0.12);
                    gain.gain.setValueAtTime(0.18, agora + i * 0.12);
                    gain.gain.exponentialRampToValueAtTime(0.001, agora + i * 0.12 + 0.14);
                    osc.connect(gain);
                    gain.connect(audioCtxVelha.destination);
                    osc.start(agora + i * 0.12);
                    osc.stop(agora + i * 0.12 + 0.14);
                });
            }
            else if (tipo === 'desistir') {
                const notas = new Array(440, 330, 220);
                notas.forEach((freq, i) => {
                    const osc = audioCtxVelha.createOscillator();
                    const gain = audioCtxVelha.createGain();
                    osc.type = 'triangle';
                    osc.frequency.setValueAtTime(freq, agora + i * 0.09);
                    gain.gain.setValueAtTime(0.2, agora + i * 0.09);
                    gain.gain.exponentialRampToValueAtTime(0.001, agora + i * 0.09 + 0.18);
                    osc.connect(gain);
                    gain.connect(audioCtxVelha.destination);
                    osc.start(agora + i * 0.09);
                    osc.stop(agora + i * 0.09 + 0.18);
                });
            }
            else if (tipo === 'reiniciar' || tipo === 'entrou') {
                const osc = audioCtxVelha.createOscillator();
                const gain = audioCtxVelha.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(340, agora);
                osc.frequency.exponentialRampToValueAtTime(510, agora + 0.09);
                gain.gain.setValueAtTime(0.16, agora);
                gain.gain.exponentialRampToValueAtTime(0.001, agora + 0.1);
                osc.connect(gain);
                gain.connect(audioCtxVelha.destination);
                osc.start(agora);
                osc.stop(agora + 0.1);
            }
        } catch (_) {}
    }

    // ---------- TOAST FLUTUANTE ----------
    function mostrarToastVelha(mensagem, tipo = 'info') {
        let toast = document.getElementById('velha-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'velha-toast';
            toast.className = 'velha-toast';
            document.body.appendChild(toast);
        }
        toast.textContent = mensagem;
        toast.className = `velha-toast show ${tipo}`;
        if (navigator.vibrate) {
            try { navigator.vibrate(tipo === 'aviso' ? [60, 40, 60] : 40); } catch (_) {}
        }
        if (toast._timer) clearTimeout(toast._timer);
        toast._timer = setTimeout(() => {
            toast.classList.remove('show');
        }, 5000);
    }

    // ---------- INICIALIZAÇÃO ----------
    function init() {
        injetarBotao();
        criarOverlay();
        criarPip();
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
                    <div class="velha-header-actions">
                        <button type="button" class="velha-minimize" id="velha-minimize-btn" title="Minimizar (Picture-in-Picture)" aria-label="Minimizar jogo">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                <line x1="5" y1="12" x2="19" y2="12"></line>
                            </svg>
                        </button>
                        <button type="button" class="velha-close" id="velha-close" aria-label="Fechar">&times;</button>
                    </div>
                </div>

                <div class="velha-modos">
                    <button type="button" class="velha-modo ativo" data-modo="pvp-online"><span class="velha-icone">👥</span> Online</button>
                    <button type="button" class="velha-modo" data-modo="cpu"><span class="velha-icone">🤖</span> vs CPU</button>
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

                <div class="velha-status" id="velha-status" aria-live="polite" aria-atomic="true">Escolha um adversário</div>

                <div class="velha-tabuleiro" id="velha-tabuleiro" role="grid" aria-label="Tabuleiro">
                    ${Array.from({ length: 9 }, (_, i) =>
                        `<button type="button" class="velha-celula" data-index="${i}" role="gridcell" aria-label="Célula ${i + 1}"></button>`
                    ).join('')}
                </div>

                <div class="velha-acoes">
                    <button type="button" class="velha-btn velha-btn-reset" id="velha-reset"><span class="velha-icone">🔄</span> Reiniciar Rodada</button>
                    <button type="button" class="velha-btn velha-btn-zerar" id="velha-zerar" disabled><span class="velha-icone">🧹</span> Zerar Placar</button>
                    <button type="button" class="velha-btn velha-btn-desistir" id="velha-desistir" disabled><span class="velha-icone">🏳️</span> Desistir</button>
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

        // ✅ Ao clicar em Fechar (X) durante partida online ativa, confirma e avisa o oponente
        overlay.querySelector('#velha-close').addEventListener('click', () => {
            if (salaAtual && (statusSalaAtual === 'jogando' || statusSalaAtual === 'finalizada')) {
                if (!confirm('Você está em uma partida online. Deseja encerrar e sair?')) return;
            }
            fechar();
        });

        overlay.querySelector('#velha-minimize-btn').addEventListener('click', () => {
            entrarModoPipVelha();
        });

        overlay.addEventListener('click', (e) => {
            if (e.target !== overlay) return;
            e.stopPropagation();
            entrarModoPipVelha();
        });

        celulas.forEach(cel => {
            cel.addEventListener('click', () => jogar(parseInt(cel.dataset.index, 10)));
        });

        overlay.querySelector('#velha-reset').addEventListener('click', async () => {
            if (jogoAtivo && !rodadaFinalizada) return;

            if (modo === 'pvp-online' && salaAtual) {
                if (!rodadaFinalizada) return;
                if (resetVotoLocal) return;
                resetVotoLocal = true;
                tocarSom('entrou');
                atualizarBotaoReset();
                await votarResetOnline();
            } else {
                tocarSom('entrou');
                novaRodadaLocal();
            }
        });

        overlay.querySelector('#velha-zerar').addEventListener('click', async () => {
            const tudoZero = placar.X === 0 && placar.O === 0 && placar.empates === 0;
            if (tudoZero) return;

            if (modo === 'pvp-online' && salaAtual) {
                tocarSom('entrou');
                await zerarPlacarOnline();
            } else {
                tocarSom('entrou');
                placar = { X: 0, O: 0, empates: 0 };
                atualizarPlacar();
                atualizarBotaoZerar();
            }
        });

        overlay.querySelector('#velha-desistir').addEventListener('click', async () => {
            if (!podeDesistir()) return;

            if (modo === 'pvp-online' && salaAtual) {
                if (!confirm('Tem certeza que deseja desistir da partida?')) return;
                await desistirOnline();
            } else if (modo === 'cpu') {
                if (!confirm('Tem certeza que deseja desistir da rodada? A CPU vencerá?')) return;
                desistirCPU();
            }
        });

        // ✅ Ao trocar para modo vs CPU durante partida online, avisa e encerra a sala para o oponente
        overlay.querySelectorAll('.velha-modo').forEach(btn => {
            btn.addEventListener('click', () => {
                const novoModo = btn.dataset.modo;
                if (novoModo === modo) return;

                if (salaAtual && (statusSalaAtual === 'jogando' || statusSalaAtual === 'finalizada')) {
                    if (!confirm('Você está em uma partida online. Trocar para vs CPU encerrará a sala para o oponente. Continuar?')) {
                        return;
                    }
                }

                overlay.querySelectorAll('.velha-modo').forEach(b => b.classList.remove('ativo'));
                btn.classList.add('ativo');
                modo = novoModo;

                overlay.querySelector('#velha-dificuldade').style.display =
                    modo === 'cpu' ? 'flex' : 'none';
                overlay.querySelector('#velha-adversarios').style.display =
                    modo === 'pvp-online' ? 'block' : 'none';
                overlay.querySelector('#velha-escolha').style.display = 'none';
                overlay.querySelector('#velha-online-info').style.display =
                    modo === 'pvp-online' ? 'block' : 'none';

                sairDaSalaOnline(false);
                limparTabuleiro();
                escolhaFeita = false;
                adversarioSelecionado = null;
                placar = { X: 0, O: 0, empates: 0 };
                resetVotoLocal = false;
                resetVotoOponente = false;
                rodadaFinalizada = false;
                jogoAtivo = false;
                atualizarPlacar();
                atualizarBotaoReset();
                atualizarBotaoZerar();
                atualizarBotaoDificuldade();
                atualizarBotaoDesistir();

                if (modo === 'cpu') {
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
                // Bloqueia apenas depois que a 1ª jogada já foi feita e a rodada ainda não terminou
                if (modo === 'cpu' && tabuleiro.some(v => v !== null) && !rodadaFinalizada) return;

                overlay.querySelectorAll('.velha-dif').forEach(b => b.classList.remove('ativo'));
                btn.classList.add('ativo');
                dificuldade = btn.dataset.dif;

                // Apenas seleciona a dificuldade; no fim da rodada só começa ao clicar em "Reiniciar Rodada"
                if (rodadaFinalizada) {
                    const nomesDif = { facil: 'Fácil', medio: 'Médio', dificil: 'Difícil' };
                    atualizarStatus(`Dificuldade: ${nomesDif[dificuldade] || dificuldade} — clique em Reiniciar Rodada`);
                } else {
                    atualizarStatus();
                }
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
            if (e.key === 'Escape' && overlay.classList.contains('show')) {
                if (salaAtual && (statusSalaAtual === 'jogando' || statusSalaAtual === 'finalizada')) {
                    if (!confirm('Você está em uma partida online. Deseja encerrar e sair?')) return;
                }
                fechar();
            }
        });
    }

    // ---------- PiP ----------
    function criarPip() {
        if (document.getElementById('velha-pip')) return;

        const pip = document.createElement('div');
        pip.id = 'velha-pip';
        pip.className = 'velha-pip';
        pip.setAttribute('role', 'button');
        pip.setAttribute('aria-label', 'Voltar para o Jogo da Velha');
        pip.title = 'Clique para expandir • Arraste para mover';
        pip.innerHTML = `
            <div class="velha-pip-header">
                <span class="velha-pip-title"># Velha</span>
                <button type="button" class="velha-pip-expand" title="Expandir">⤢</button>
            </div>
            <div class="velha-pip-board" id="velha-pip-board"></div>
            <div class="velha-pip-status" id="velha-pip-status">Aguardando...</div>
        `;
        document.body.appendChild(pip);

        restaurarPosicaoPipVelha(pip);
        configurarDragPipVelha(pip);

        pip.addEventListener('click', () => {
            if (pip.dataset.arrastou === "1") {
                pip.dataset.arrastou = "0";
                return;
            }
            sairModoPipVelha();
        });
    }

    function entrarModoPipVelha() {
        const ov = document.getElementById('velha-overlay');
        const pip = document.getElementById('velha-pip');
        if (!ov || !pip) return;

        modoPipVelha = true;
        ov.classList.remove('show');
        document.body.style.overflow = '';
        pip.classList.add('show');
        renderizarPip();
        salvarEstadoPipVelha(); // ✅ 
    }

    function sairModoPipVelha() {
        const ov = document.getElementById('velha-overlay');
        const pip = document.getElementById('velha-pip');
        if (!ov) return;

        modoPipVelha = false;
        if (pip) pip.classList.remove('show');
        ov.classList.add('show');
        document.body.style.overflow = 'hidden';
        salvarEstadoPipVelha(); // ✅ 
    }

    function configurarDragPipVelha(pipBox) {
        let arrastando = false;
        let moveu = false;
        let startX = 0, startY = 0;
        let origLeft = 0, origTop = 0;
        let pointerId = null;

        const iniciarDrag = (clientX, clientY, id) => {
            arrastando = true;
            moveu = false;
            pointerId = id;
            startX = clientX;
            startY = clientY;
            const rect = pipBox.getBoundingClientRect();
            origLeft = rect.left;
            origTop = rect.top;
            pipBox.style.left = rect.left + "px";
            pipBox.style.top = rect.top + "px";
            pipBox.style.right = "auto";
            pipBox.style.bottom = "auto";
            pipBox.classList.add("dragging");
        };

        const moverDrag = (clientX, clientY) => {
            if (!arrastando) return;
            const dx = clientX - startX;
            const dy = clientY - startY;
            if (!moveu && Math.hypot(dx, dy) > 5) {
                moveu = true;
                pipBox.dataset.arrastou = "1";
            }
            if (!moveu) return;
            const rect = pipBox.getBoundingClientRect();
            const novoLeft = Math.max(8, Math.min(origLeft + dx, window.innerWidth - rect.width - 8));
            const novoTop = Math.max(8, Math.min(origTop + dy, window.innerHeight - rect.height - 8));
            pipBox.style.left = novoLeft + "px";
            pipBox.style.top = novoTop + "px";
        };

        const finalizarDrag = () => {
            if (!arrastando) return;
            arrastando = false;
            pipBox.classList.remove("dragging");
            pointerId = null;
            if (moveu) {
                try {
                    const rect = pipBox.getBoundingClientRect();
                    localStorage.setItem("velha-pip-posicao", JSON.stringify({ left: rect.left, top: rect.top }));
                } catch (_) {}
                setTimeout(() => { pipBox.dataset.arrastou = "0"; }, 0);
            }
        };

        pipBox.addEventListener("pointerdown", (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            iniciarDrag(e.clientX, e.clientY, e.pointerId);
            try { pipBox.setPointerCapture(e.pointerId); } catch (_) {}
        });
        pipBox.addEventListener("pointermove", (e) => {
            if (!arrastando || e.pointerId !== pointerId) return;
            moverDrag(e.clientX, e.clientY);
        });
        pipBox.addEventListener("pointerup", (e) => {
            if (e.pointerId !== pointerId) return;
            finalizarDrag();
        });
        pipBox.addEventListener("pointercancel", (e) => {
            if (e.pointerId !== pointerId) return;
            finalizarDrag();
        });

        window.addEventListener("resize", () => {
            if (!pipBox.classList.contains("show")) return;
            const rect = pipBox.getBoundingClientRect();
            if (rect.right > window.innerWidth) {
                pipBox.style.left = Math.max(8, window.innerWidth - rect.width - 8) + "px";
            }
            if (rect.bottom > window.innerHeight) {
                pipBox.style.top = Math.max(8, window.innerHeight - rect.height - 8) + "px";
            }
        });
    }

    function restaurarPosicaoPipVelha(pipBox) {
        try {
            const salvo = localStorage.getItem("velha-pip-posicao");
            if (!salvo) return;
            const { left, top } = JSON.parse(salvo);
            if (typeof left !== "number" || typeof top !== "number") return;
            requestAnimationFrame(() => {
                const w = pipBox.offsetWidth || 170;
                const h = pipBox.offsetHeight || 210;
                const safeLeft = Math.max(8, Math.min(left, window.innerWidth - w - 8));
                const safeTop = Math.max(8, Math.min(top, window.innerHeight - h - 8));
                pipBox.style.left = safeLeft + "px";
                pipBox.style.top = safeTop + "px";
                pipBox.style.right = "auto";
                pipBox.style.bottom = "auto";
            });
        } catch (_) {}
    }

    function renderizarPip() {
        const pip = document.getElementById('velha-pip');
        const pipBoard = document.getElementById('velha-pip-board');
        const pipStatus = document.getElementById('velha-pip-status');
        if (!pip || !pipBoard) return;

        pipBoard.innerHTML = '';
        for (let i = 0; i < 9; i++) {
            const cell = document.createElement('div');
            cell.className = 'velha-pip-cell';
            const val = tabuleiro[i];
            if (val === 'X') {
                cell.textContent = 'X';
                cell.classList.add('velha-pip-x');
            } else if (val === 'O') {
                cell.textContent = 'O';
                cell.classList.add('velha-pip-o');
            }
            if (val && LINHAS.some(([a, b, c]) =>
                tabuleiro[a] === val && tabuleiro[b] === val && tabuleiro[c] === val && [a, b, c].includes(i)
            )) {
                cell.classList.add('velha-pip-win');
            }
            pipBoard.appendChild(cell);
        }

        let texto = '';
        let minhaVez = false;

        if (modo === 'pvp-online') {
            if (!salaAtual || !meuSimbolo) {
                texto = 'Escolha adversário...';
            } else if (!jogoAtivo) {
                texto = 'Aguardando...';
            } else {
                minhaVez = jogadorAtual === meuSimbolo;
                texto = minhaVez
                    ? `🟢 Sua vez (${meuSimbolo})`
                    : `⏳ Vez de ${formatarNome(oponenteNome)}`;
            }
        } else {
            if (!jogoAtivo) {
                texto = 'Rodada encerrada';
            } else {
                minhaVez = jogadorAtual === 'X';
                texto = minhaVez ? '🟢 Sua vez (X)' : '⏳ Vez da CPU (O)';
            }
        }

        if (!jogoAtivo && tabuleiro.some(c => c !== null)) {
            const v = verificarVencedor();
            if (v) texto = `🏆 ${v.jogador} venceu!`;
            else if (tabuleiro.every(c => c !== null)) texto = '🤝 Empate!';
        }

        if (pipStatus) pipStatus.textContent = texto;
        pip.classList.toggle('minha-vez', minhaVez);
    }

    function salvarEstadoPipVelha() {
        const modalAberto = overlay && overlay.classList.contains('show');
        if (!modoPipVelha && !modalAberto) {
            sessionStorage.removeItem("velha-pip-estado");
            return;
        }
        try {
            const exibicao = modoPipVelha ? 'pip' : 'modal';
            if (modo === 'cpu') {
                sessionStorage.setItem("velha-pip-estado", JSON.stringify({
                    modo: 'cpu',
                    exibicao,
                    tabuleiro,
                    jogadorAtual,
                    jogoAtivo,
                    rodadaFinalizada,
                    placar,
                    dificuldade,
                    proximoInicioCPU
                }));
            } else if (modo === 'pvp-online' && salaAtual && meuSimbolo) {
                sessionStorage.setItem("velha-pip-estado", JSON.stringify({
                    modo: 'pvp-online',
                    exibicao,
                    salaAtual,
                    meuSimbolo,
                    oponenteNome
                }));
            } else {
                sessionStorage.removeItem("velha-pip-estado");
            }
        } catch (_) {}
    }

        function restaurarEstadoPipAposReload() {
        const salvo = sessionStorage.getItem("velha-pip-estado");
        if (!salvo) return;

        try {
            const st = JSON.parse(salvo);

            // 1. Restauração imediata do modo vs CPU (Modal ou PiP)
            if (st.modo === 'cpu') {
                modo = 'cpu';
                tabuleiro = Array.isArray(st.tabuleiro) ? st.tabuleiro : Array(9).fill(null);
                jogadorAtual = st.jogadorAtual || 'X';
                jogoAtivo = !!st.jogoAtivo;
                rodadaFinalizada = !!st.rodadaFinalizada;
                placar = st.placar || { X: 0, O: 0, empates: 0 };
                dificuldade = st.dificuldade || 'medio';
                proximoInicioCPU = st.proximoInicioCPU || 'O';

                overlay.querySelectorAll('.velha-modo').forEach(b => {
                    b.classList.toggle('ativo', b.dataset.modo === 'cpu');
                });
                overlay.querySelectorAll('.velha-dif').forEach(b => {
                    b.classList.toggle('ativo', b.dataset.dif === dificuldade);
                });
                overlay.querySelector('#velha-dificuldade').style.display = 'flex';
                overlay.querySelector('#velha-adversarios').style.display = 'none';
                overlay.querySelector('#velha-online-info').style.display = 'none';

                celulas.forEach((cel, i) => {
                    const val = tabuleiro[i];
                    cel.textContent = val || '';
                    cel.classList.toggle('velha-x', val === 'X');
                    cel.classList.toggle('velha-o', val === 'O');
                    cel.disabled = !!val || !jogoAtivo;
                });

                atualizarPlacar();
                atualizarBotaoReset();
                atualizarBotaoZerar();
                atualizarBotaoDificuldade();
                atualizarBotaoDesistir();
                atualizarStatus();

                // ✅ Reabre no mesmo formato em que estava (PiP ou Modal grande)
                if (st.exibicao === 'pip') {
                    entrarModoPipVelha();
                } else {
                    overlay.classList.add('show');
                    document.body.style.overflow = 'hidden';
                }

                // Se estava na vez da CPU ao dar F5, retoma a jogada dela
                if (jogoAtivo && jogadorAtual === 'O') {
                    setTimeout(jogadaCPU, 500);
                }
            }
        } catch (_) {
            sessionStorage.removeItem("velha-pip-estado");
        }
    }

    // ✅ Reconecta o modo Online (Modal ou PiP) — aguenta infinitos F5 seguidos
    function reconectarPipOnlineAposReload() {
        const salvo = sessionStorage.getItem("velha-pip-estado");
        if (!salvo || !db || !meuUser?.id) return;

        try {
            const st = JSON.parse(salvo);
            if (st.modo !== 'pvp-online' || !st.salaAtual || !st.meuSimbolo) return;

            getFs().then((fs) => {
                const { doc, getDoc, onSnapshot } = fs;
                getDoc(doc(db, "velha_partidas", st.salaAtual)).then((snap) => {
                    if (!snap.exists() || snap.data().status === 'encerrada') {
                        sessionStorage.removeItem("velha-pip-estado");
                        return;
                    }

                    modo = 'pvp-online';
                    salaAtual = st.salaAtual;
                    meuSimbolo = st.meuSimbolo;
                    oponenteNome = st.oponenteNome || 'Oponente';

                    overlay.querySelectorAll('.velha-modo').forEach(b => {
                        b.classList.toggle('ativo', b.dataset.modo === 'pvp-online');
                    });
                    overlay.querySelector('#velha-dificuldade').style.display = 'none';
                    overlay.querySelector('#velha-adversarios').style.display = 'none';
                    overlay.querySelector('#velha-escolha').style.display = 'none';
                    const info = overlay.querySelector('#velha-online-info');
                    info.style.display = 'block';
                    info.classList.remove('encerrada');

                    // ✅ 1º: Ativa o Modal ou PiP ANTES de aplicarEstadoRemoto()
                    if (st.exibicao === 'pip') {
                        entrarModoPipVelha();
                    } else {
                        modoPipVelha = false;
                        overlay.classList.add('show');
                        document.body.style.overflow = 'hidden';
                    }

                    // ✅ 2º: Aplica os dados da sala e garante que o estado continue salvo para os próximos F5
                    aplicarEstadoRemoto(snap.data());
                    salvarEstadoPipVelha();

                    if (unsubSala) { try { unsubSala(); } catch (_) {} }
                    unsubSala = onSnapshot(doc(db, "velha_partidas", salaAtual), (snap2) => {
                        if (!snap2.exists()) {
                            if (salaAtual === st.salaAtual) {
                                sairDaSalaOnline(true);
                                voltarParaAdversarios('A partida foi encerrada.');
                            }
                            return;
                        }
                        aplicarEstadoRemoto(snap2.data());
                    });
                }).catch(() => {}); // ✅ Não apaga em falha temporária de rede
            }).catch(() => {});
        } catch (_) {
            sessionStorage.removeItem("velha-pip-estado");
        }
    }

    // ---------- FIREBASE ----------
    function initFirebase(database, usuario) {
        db = database;
        meuUser = usuario;
        meuNome = usuario?.name || 'Jogador';

        import(FIRESTORE_URL).then((fs) => {
            fsMod = fs;
            escutarConvites();
            restaurarEstadoPipAposReload();   // ✅
            reconectarPipOnlineAposReload(); // ✅
        }).catch((err) => console.error('[JogoVelha] erro ao carregar Firestore:', err));
    }

    function getFs() {
        return fsMod ? Promise.resolve(fsMod) : import(FIRESTORE_URL).then((fs) => { fsMod = fs; return fs; });
    }

    function escutarConvites() {
        if (!db || !meuUser?.id) return;
        getFs().then((fs) => {
            const { collection, query, where, onSnapshot, deleteDoc } = fs;
            if (unsubConvites) unsubConvites();
            const q = query(
                collection(db, "velha_partidas"),
                where("jogadorAlvoId", "==", meuUser.id)
            );
            unsubConvites = onSnapshot(q, (snap) => {
                const agora = Date.now();
                const LIMITE_MS = 2 * 60 * 1000;

                const convitesValidos = [];
                snap.forEach((d) => {
                    const sala = { id: d.id, ...d.data() };
                    if (sala.status !== 'aguardando') return;
                    if (sala.criadaEm && (agora - sala.criadaEm) > LIMITE_MS) {
                        deleteDoc(d.ref).catch(() => {});
                        return;
                    }
                    if (convitesProcessados.has(sala.id)) return;
                    convitesValidos.push({ ref: d.ref, sala });
                });

                if (convitesValidos.length === 0) return;

                const porRemetente = new Map();
                convitesValidos.forEach((c) => {
                    const key = c.sala.criadaPor || c.sala.jogadorXNome || c.sala.jogadorONome || 'desconhecido';
                    if (!porRemetente.has(key)) porRemetente.set(key, []);
                    porRemetente.get(key).push(c);
                });

                porRemetente.forEach((lista) => {
                    lista.sort((a, b) => (b.sala.criadaEm || 0) - (a.sala.criadaEm || 0));
                    const principal = lista[0];
                    const sala = principal.sala;

                    lista.forEach((c) => convitesProcessados.add(c.sala.id));
                    lista.slice(1).forEach((c) => {
                        deleteDoc(c.ref).catch(() => {});
                    });

                    const simboloDesafiante = sala.jogadorX ? 'X' : 'O';
                    const desafianteNome = formatarNome(sala.jogadorXNome || sala.jogadorONome || 'Alguém');
                    const aceitar = confirm(
                        `${desafianteNome} te desafiou para o Jogo da Velha como ${simboloDesafiante}! Aceitar?`
                    );
                    if (aceitar) {
                        entrarNaSala(sala.id);
                    } else {
                        deleteDoc(principal.ref).catch(() => {});
                    }
                });
            }, (err) => {
                console.error('[JogoVelha] erro ao escutar convites:', err);
            });
        }).catch((err) => console.error('[JogoVelha] erro import escutarConvites:', err));
    }

    // ---------- ADVERSÁRIOS ----------
    function carregarAdversarios() {
        if (!db || !meuUser?.id) return;
        const lista = overlay.querySelector('#velha-adversarios-lista');
        lista.innerHTML = 'Carregando...';
        getFs().then((fs) => {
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
                    lista.innerHTML = 'Nenhum outro usuário online.';
                    return;
                }
                adversarios.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
                adversarios.forEach((u) => {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'velha-adversario-btn';
                    btn.dataset.uid = u.id;
                    btn.textContent = formatarNome(u.name);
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
        sairDaSalaOnline(false);
        limparTabuleiro();
        escolhaFeita = false;
        adversarioSelecionado = null;
        placar = { X: 0, O: 0, empates: 0 };
        resetVotoLocal = false;
        resetVotoOponente = false;
        rodadaFinalizada = false;
        jogoAtivo = false;
        atualizarPlacar();
        atualizarBotaoReset();
        atualizarBotaoZerar();
        atualizarBotaoDificuldade();
        atualizarBotaoDesistir();

        if (modo === 'pvp-online') {
            overlay.querySelector('#velha-adversarios').style.display = 'block';
            overlay.querySelector('#velha-escolha').style.display = 'none';
            const info = overlay.querySelector('#velha-online-info');
            info.style.display = 'block';
            info.classList.remove('encerrada');
            info.textContent = 'Escolha um usuário online para desafiá-lo.';
            atualizarStatus('Escolha um adversário');
            carregarAdversarios();
        } else {
            overlay.querySelector('#velha-adversarios').style.display = 'none';
            overlay.querySelector('#velha-escolha').style.display = 'none';
            overlay.querySelector('#velha-online-info').style.display = 'none';
            proximoInicioCPU = 'X';
            novaRodadaLocal();
        }
        tocarSom('entrou');
    }

    function fechar() {
        if (!overlay) return;
        sairDaSalaOnline(false);
        if (window.__unsubVelhaAdv) { try { window.__unsubVelhaAdv(); } catch (_) {} window.__unsubVelhaAdv = null; }
        overlay.classList.remove('show');
        const pip = document.getElementById('velha-pip');
        if (pip) pip.classList.remove('show');
        modoPipVelha = false;
        sessionStorage.removeItem("velha-pip-estado"); // ✅ 
        document.body.style.overflow = '';
        resetVotoLocal = false;
        resetVotoOponente = false;
    }

    function destroy() {
        fechar();
        if (unsubSala) { try { unsubSala(); } catch (_) {} unsubSala = null; }
        if (unsubConvites) { try { unsubConvites(); } catch (_) {} unsubConvites = null; }
        if (window.__unsubVelhaAdv) { try { window.__unsubVelhaAdv(); } catch (_) {} window.__unsubVelhaAdv = null; }
        if (conviteTimeoutId) { clearTimeout(conviteTimeoutId); conviteTimeoutId = null; }
        if (salaEncerradaTimeoutId) { clearTimeout(salaEncerradaTimeoutId); salaEncerradaTimeoutId = null; }
        convitesProcessados.clear();
    }

    // ---------- CRIAR DESAFIO ----------
    function criarSalaDesafio(alvo, simboloEscolhido) {
        if (!db || !meuUser?.id || !alvo?.id) return;
        getFs().then((fs) => {
            const { doc, setDoc, onSnapshot } = fs;
            sairDaSalaOnline(false);
            atualizarStatus('Enviando desafio...');
            const salaId = 'sala_' + meuUser.id + '_' + Date.now();
            salaAtual = salaId;
            statusSalaAtual = 'aguardando';
            meuSimbolo = simboloEscolhido;
            oponenteNome = alvo.name;
            jogoAtivo = false;
            rodadaFinalizada = false;
            placar = { X: 0, O: 0, empates: 0 };
            resetVotoLocal = false;
            resetVotoOponente = false;
            atualizarPlacar();
            atualizarBotaoReset();
            atualizarBotaoZerar();
            atualizarBotaoDificuldade();
            atualizarBotaoDesistir();
            limparTabuleiro();
            const info = overlay.querySelector('#velha-online-info');
            info.style.display = 'block';
            info.classList.remove('encerrada');
            info.textContent = `Desafio enviado para ${formatarNome(alvo.name)}. Aguardando aceite...`;
            atualizarStatus(`Aguardando ${formatarNome(alvo.name)} aceitar...`);
            const dadosSala = {
                jogadorX: simboloEscolhido === 'X' ? meuUser.id : null,
                jogadorXNome: simboloEscolhido === 'X' ? meuUser.name : null,
                jogadorO: simboloEscolhido === 'O' ? meuUser.id : null,
                jogadorONome: simboloEscolhido === 'O' ? meuUser.name : null,
                jogadorAlvoId: alvo.id,
                jogadorAlvoNome: alvo.name,
                tabuleiro: Array(9).fill(null),
                vez: 'X',
                iniciador: 'X',
                status: 'aguardando',
                vencedor: null,
                placar: { X: 0, O: 0, empates: 0 },
                resetVotos: {},
                criadaEm: Date.now(),
                criadaPor: meuUser.id
            };
            setDoc(doc(db, "velha_partidas", salaId), dadosSala).then(() => {
                if (conviteTimeoutId) clearTimeout(conviteTimeoutId);
                conviteTimeoutId = setTimeout(() => {
                    if (salaAtual !== salaId) return;
                    getFs().then((fs2) => {
                        const { doc: docFn, getDoc, deleteDoc } = fs2;
                        getDoc(docFn(db, "velha_partidas", salaId)).then((snap) => {
                            if (snap.exists() && snap.data().status === 'aguardando') {
                                deleteDoc(docFn(db, "velha_partidas", salaId)).catch(() => {});
                                if (salaAtual === salaId) {
                                    sairDaSalaOnline(true);
                                    voltarParaAdversarios('Convite expirado.');
                                }
                            }
                        }).catch(() => {});
                    }).catch(() => {});
                }, 2 * 60 * 1000);

                unsubSala = onSnapshot(doc(db, "velha_partidas", salaId), (snap) => {
                    if (!snap.exists()) {
                        if (salaAtual === salaId) {
                            sairDaSalaOnline(true);
                            voltarParaAdversarios('Desafio recusado ou expirado.');
                        }
                        return;
                    }
                    aplicarEstadoRemoto(snap.data());
                }, (err) => {
                    console.error('[JogoVelha] erro listener sala:', err);
                    atualizarStatus('Erro ao sincronizar sala: ' + (err.code || err.message));
                });
            }).catch((err) => {
                console.error('[JogoVelha] erro ao salvar sala:', err);
                atualizarStatus('Erro ao enviar convite: ' + (err.code || err.message));
                info.textContent = 'Não foi possível enviar o desafio. Verifique sua conexão ou permissões.';
                salaAtual = null;
                statusSalaAtual = null;
            });
        }).catch((err) => console.error('[JogoVelha] erro criar desafio:', err));
    }

    // ---------- ENTRAR NA SALA ----------
    function entrarNaSala(salaId) {
        if (!db || !meuUser?.id) return;
        getFs().then((fs) => {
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
                    vez: iniciadorSala,
                    iniciador: iniciadorSala,
                    resetVotos: {}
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
                statusSalaAtual = 'jogando';
                meuSimbolo = meuSimboloNaSala;
                oponenteNome = meuSimboloNaSala === 'X' ? data.jogadorONome : data.jogadorXNome;
                jogoAtivo = true;
                rodadaFinalizada = false;
                resetVotoLocal = false;
                resetVotoOponente = false;
                atualizarBotaoReset();
                atualizarBotaoZerar();
                atualizarBotaoDificuldade();
                atualizarBotaoDesistir();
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
                info.classList.remove('encerrada');
                info.textContent = `Você é ${meuSimbolo} — oponente: ${formatarNome(oponenteNome)}`;
                limparTabuleiro();
                atualizarStatus(`Sua vez (${meuSimbolo})`);
                salvarEstadoPipVelha();
                unsubSala = onSnapshot(doc(db, "velha_partidas", salaId), (snap2) => {
                    if (!snap2.exists()) return;
                    aplicarEstadoRemoto(snap2.data());
                });
            }).catch((err) => console.error('[JogoVelha] erro ao entrar na sala:', err));
        }).catch((err) => console.error('[JogoVelha] erro import entrarNaSala:', err));
    }

    // ---------- SINCRONIZAÇÃO REMOTA ----------
    function aplicarEstadoRemoto(data) {
        // ✅ 1. Verifica jogada ou fim de partida ANTES de atualizar statusSalaAtual e tabuleiro
        const novoTab = data.tabuleiro || Array(9).fill(null);
        const tabMudou = tabuleiro.join(',') !== novoTab.join(',');

        if (tabMudou && data.vez === meuSimbolo && data.status === 'jogando') {
            const simboloOponente = meuSimbolo === 'X' ? 'O' : 'X';
            tocarSom(simboloOponente === 'X' ? 'jogadaX' : 'jogadaO');
        }

        if (statusSalaAtual !== 'finalizada' && data.status === 'finalizada') {
            if (data.desistiuPor) {
                tocarSom('desistir'); // ✅ Som de desistência
            } else if (data.vencedor === 'empate') {
                tocarSom('empate');
            } else if (data.vencedor === meuSimbolo) {
                tocarSom('vitoria');
            } else if (data.vencedor) {
                tocarSom('derrota');
            }
        }

        // ✅ 2. Atualiza o status local da sala
        statusSalaAtual = data.status || null;

        if (data.placar) {
            placar = {
                X: data.placar.X || 0,
                O: data.placar.O || 0,
                empates: data.placar.empates || 0
            };
            atualizarPlacar();
        }

        if (data.resetVotos !== undefined) {
            const jogadores = [data.jogadorX, data.jogadorO].filter(Boolean);
            const oponenteId = jogadores.find(id => id !== meuUser?.id);
            resetVotoOponente = !!(oponenteId && data.resetVotos[oponenteId]);
            resetVotoLocal = !!(meuUser?.id && data.resetVotos[meuUser.id]);
            atualizarBotaoReset();
        }

        tabuleiro = novoTab;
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
            info.classList.remove('encerrada');
            info.textContent = `Você é ${meuSimbolo} — oponente: ${formatarNome(oponenteNome)}`;
        }
        if (data.status === 'aguardando') {
            atualizarStatus('Aguardando oponente aceitar...');
            jogoAtivo = false;
            rodadaFinalizada = false;
        } else if (data.status === 'jogando') {
            jogoAtivo = true;
            rodadaFinalizada = false;
            jogadorAtual = data.vez;
            resetVotoLocal = false;
            resetVotoOponente = false;
            atualizarBotaoReset();
            overlay.querySelector('#velha-adversarios').style.display = 'none';
            overlay.querySelector('#velha-escolha').style.display = 'none';
            atualizarStatus(data.vez === meuSimbolo ? `Sua vez (${meuSimbolo})` : `Vez do oponente (${data.vez})`);
        } else if (data.status === 'finalizada') {
            jogoAtivo = false;
            rodadaFinalizada = true;
            resetVotoLocal = false;
            resetVotoOponente = false;
            atualizarBotaoReset();
            overlay.querySelector('#velha-adversarios').style.display = 'none';
            overlay.querySelector('#velha-escolha').style.display = 'none';
            if (data.vencedor === 'empate') {
                atualizarStatus('🤝 Empate!');
            } else if (data.desistiuPor) {
                atualizarStatus(`🏆 ${data.vencedor} venceu (${data.desistiuPor} desistiu)`);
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
            rodadaFinalizada = false;
            if (salaAtual) {
                tocarSom('saiu');
                const quemEncerrou = formatarNome(data.encerradaPor || oponenteNome || 'O oponente');
                const salaParaDeletar = salaAtual;

                mostrarToastVelha(`⚠️ ${quemEncerrou} saiu do Jogo da Velha e encerrou a partida!`, 'aviso');

                sairDaSalaOnline(true);

                voltarParaAdversarios(`⚠️ ${quemEncerrou} saiu e encerrou a partida.`);
                const info = overlay?.querySelector('#velha-online-info');
                if (info) {
                    info.style.display = 'block';
                    info.classList.add('encerrada');
                    info.textContent = `⚠️ ${quemEncerrou} saiu do jogo e encerrou a partida.`;
                }

                if (salaEncerradaTimeoutId) clearTimeout(salaEncerradaTimeoutId);
                salaEncerradaTimeoutId = setTimeout(() => {
                    getFs().then((fs) => {
                        const { doc, deleteDoc } = fs;
                        deleteDoc(doc(db, "velha_partidas", salaParaDeletar)).catch(() => {});
                    }).catch(() => {});
                }, 15000);
            }
        }
        atualizarBotaoZerar();
        atualizarBotaoDificuldade();
        atualizarBotaoDesistir();
        if (modoPipVelha) renderizarPip();
        salvarEstadoPipVelha();
    }

    function sairDaSalaOnline(silencioso = false) {
        if (unsubSala) { try { unsubSala(); } catch (_) {} unsubSala = null; }
        if (salaAtual && db && !silencioso) {
            const salaIdParaEncerrar = salaAtual;
            const nomeFormatado = formatarNome(meuUser?.name || meuNome);
            const estavaJogando = (statusSalaAtual === 'jogando' || statusSalaAtual === 'finalizada');
            getFs().then((fs) => {
                const { doc, updateDoc, addDoc, collection } = fs;
                updateDoc(doc(db, "velha_partidas", salaIdParaEncerrar), {
                    status: 'encerrada',
                    encerradaPor: nomeFormatado,
                    encerradaEm: Date.now(),
                    resetVotos: {}
                }).catch(() => {});

                // ✅ Envia aviso no chat se a partida já tinha começado
                if (estavaJogando) {
                    addDoc(collection(db, "mensagens"), {
                        isSystem: true,
                        content: `# ${nomeFormatado} saiu e encerrou a partida de Jogo da Velha`,
                        timestamp: Date.now()
                    }).catch(() => {});
                }
            }).catch(() => {});
        }
        salaAtual = null;
        statusSalaAtual = null;
        meuSimbolo = null;
        oponenteNome = null;
        resetVotoLocal = false;
        resetVotoOponente = false;
        sessionStorage.removeItem("velha-pip-estado"); // ✅
        if (overlay) atualizarBotaoReset();
    }

    // ---------- DESISTIR ONLINE ----------
    async function desistirOnline() {
        if (!db || !salaAtual || !meuSimbolo) return;
        getFs().then((fs) => {
            const { doc, runTransaction } = fs;
            runTransaction(db, async (tx) => {
                const ref = doc(db, "velha_partidas", salaAtual);
                const snap = await tx.get(ref);
                if (!snap.exists()) return;
                const data = snap.data();
                if (data.status === 'encerrada' || data.status === 'finalizada') return;
                const vencedorSimbolo = meuSimbolo === 'X' ? 'O' : 'X';
                tx.update(ref, {
                    status: 'finalizada',
                    vencedor: vencedorSimbolo,
                    desistiuPor: formatarNome(meuUser?.name || meuNome),
                    resetVotos: {}
                });
            }).catch((err) => {
                console.error('[JogoVelha] erro desistir:', err);
            });
        }).catch(() => {});
    }

    // ---------- DESISTIR CPU ----------
    function desistirCPU() {
        if (!jogoAtivo || modo !== 'cpu') return;
        jogoAtivo = false;
        rodadaFinalizada = true;
        celulas.forEach(c => c.disabled = true);
        placar.O++;
        atualizarPlacar();
        atualizarStatus('🏆 CPU venceu (você desistiu)');
        atualizarBotaoReset();
        atualizarBotaoZerar();
        atualizarBotaoDificuldade();
        atualizarBotaoDesistir();
        tocarSom('desistir');
        if (modoPipVelha) renderizarPip();
    }

    function voltarParaAdversarios(mensagem) {
        limparTabuleiro();
        jogoAtivo = false;
        rodadaFinalizada = false;
        escolhaFeita = false;
        adversarioSelecionado = null;
        resetVotoLocal = false;
        resetVotoOponente = false;
        atualizarBotaoReset();
        atualizarBotaoZerar();
        atualizarBotaoDificuldade();
        atualizarBotaoDesistir();
        overlay.querySelector('#velha-adversarios').style.display = 'block';
        overlay.querySelector('#velha-escolha').style.display = 'none';
        const info = overlay.querySelector('#velha-online-info');
        info.style.display = 'block';
        info.classList.remove('encerrada');
        info.textContent = mensagem || 'Escolha um usuário online para desafiá-lo.';
        atualizarStatus(mensagem ? mensagem : 'Escolha um adversário');
        carregarAdversarios();
        if (modoPipVelha) renderizarPip();
    }

    // ---------- LÓGICA LOCAL (CPU) ----------
    function novaRodadaLocal() {
        limparTabuleiro();
        jogoAtivo = true;
        rodadaFinalizada = false;
        jogadorAtual = proximoInicioCPU;
        proximoInicioCPU = proximoInicioCPU === 'X' ? 'O' : 'X';
        resetVotoLocal = false;
        resetVotoOponente = false;
        atualizarBotaoReset();
        atualizarBotaoDificuldade();
        atualizarBotaoDesistir();
        atualizarStatus();
        if (jogadorAtual === 'O' && modo === 'cpu') {
            setTimeout(jogadaCPU, 450);
        }
        if (modoPipVelha) renderizarPip();
        salvarEstadoPipVelha();
    }

    // ---------- VOTO DE RESET ONLINE ----------
    function votarResetOnline() {
        if (!db || !salaAtual || !meuUser?.id) return Promise.resolve();
        return getFs().then((fs) => {
            const { doc, runTransaction } = fs;
            return runTransaction(db, async (tx) => {
                const ref = doc(db, "velha_partidas", salaAtual);
                const snap = await tx.get(ref);
                if (!snap.exists()) return;
                const data = snap.data();
                if (data.status !== 'finalizada') return;

                const votos = { ...(data.resetVotos || {}) };
                votos[meuUser.id] = true;

                const jogadores = [data.jogadorX, data.jogadorO].filter(Boolean);
                const todosVotaram = jogadores.length === 2 && jogadores.every(id => votos[id]);

                if (todosVotaram) {
                    const iniciadorAnterior = data.iniciador || 'X';
                    const proximoInicio = iniciadorAnterior === 'X' ? 'O' : 'X';
                    tx.update(ref, {
                        tabuleiro: Array(9).fill(null),
                        vez: proximoInicio,
                        iniciador: proximoInicio,
                        status: 'jogando',
                        vencedor: null,
                        resetVotos: {},
                        ultimoResetPor: meuUser?.name || null,
                        ultimoResetEm: Date.now()
                    });
                } else {
                    tx.update(ref, { resetVotos: votos });
                }
            }).catch((err) => {
                console.error('[JogoVelha] erro votar reset:', err);
                resetVotoLocal = false;
                atualizarBotaoReset();
            });
        }).catch(() => {});
    }

    function zerarPlacarOnline() {
        if (!db || !salaAtual) return Promise.resolve();
        return getFs().then((fs) => {
            const { doc, runTransaction } = fs;
            return runTransaction(db, async (tx) => {
                const ref = doc(db, "velha_partidas", salaAtual);
                const snap = await tx.get(ref);
                if (!snap.exists()) return;
                tx.update(ref, {
                    placar: { X: 0, O: 0, empates: 0 }
                });
            }).catch((err) => {
                console.error('[JogoVelha] erro zerar placar:', err);
            });
        }).catch(() => {});
    }

    function limparTabuleiro() {
        tabuleiro = Array(9).fill(null);
        celulas.forEach(cel => {
            cel.textContent = '';
            cel.classList.remove('velha-x', 'velha-o', 'velha-win');
            cel.disabled = false;
        });
        if (modoPipVelha) renderizarPip();
    }

    function jogar(index) {
        if (!jogoAtivo || tabuleiro[index] !== null) return;
        if (modo === 'pvp-online' && jogadorAtual !== meuSimbolo) return;
        tabuleiro[index] = jogadorAtual;
        renderizarCelula(index, jogadorAtual);
        tocarSom(jogadorAtual === 'X' ? 'jogadaX' : 'jogadaO'); // ✅ Som diferente para X e O

        const vencedor = verificarVencedor();
        let statusFinal = 'jogando';
        let vencedorFinal = null;
        let vezFinal = jogadorAtual === 'X' ? 'O' : 'X';

        if (vencedor) {
            statusFinal = 'finalizada';
            vencedorFinal = vencedor.jogador;
            jogoAtivo = false;
            rodadaFinalizada = true;
            celulas.forEach(c => c.disabled = true);
            vencedor.linha.forEach(i => celulas[i].classList.add('velha-win'));
            placar[vencedor.jogador]++;
            atualizarPlacar();
            atualizarStatus(`🏆 ${vencedor.jogador} venceu!`);

            // ✅ Toca vitória se você ganhou; toca derrota se a CPU ou o oponente ganhou
            const euVenci = (modo === 'cpu' && vencedor.jogador === 'X') ||
                            (modo === 'pvp-online' && vencedor.jogador === meuSimbolo);
            tocarSom(euVenci ? 'vitoria' : 'derrota');
        } else if (tabuleiro.every(c => c !== null)) {
            statusFinal = 'finalizada';
            vencedorFinal = 'empate';
            jogoAtivo = false;
            rodadaFinalizada = true;
            celulas.forEach(c => c.disabled = true);
            placar.empates++;
            atualizarPlacar();
            atualizarStatus('🤝 Empate!');
            tocarSom('empate'); // ✅ Som próprio de empate
        } else {
            jogadorAtual = vezFinal;
            atualizarStatus();
        }
        if (modo === 'pvp-online' && salaAtual && db) {
            getFs().then((fs) => {
                const { doc, updateDoc } = fs;
                updateDoc(doc(db, "velha_partidas", salaAtual), {
                    tabuleiro,
                    vez: vezFinal,
                    status: statusFinal,
                    vencedor: vencedorFinal,
                    placar,
                    resetVotos: {}
                }).catch(() => {});
            }).catch(() => {});
        }
        if (modo === 'cpu' && jogadorAtual === 'O' && jogoAtivo) {
            setTimeout(jogadaCPU, 450);
        }
        atualizarBotaoZerar();
        atualizarBotaoDificuldade();
        atualizarBotaoReset();
        atualizarBotaoDesistir();
        if (modoPipVelha) renderizarPip();
        salvarEstadoPipVelha();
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
        atualizarBotaoZerar();
    }

    function atualizarBotaoZerar() {
        const btn = overlay?.querySelector('#velha-zerar');
        if (!btn) return;
        const tudoZero = placar.X === 0 && placar.O === 0 && placar.empates === 0;
        btn.disabled = tudoZero;
    }

    function atualizarBotaoDificuldade() {
        const btns = overlay?.querySelectorAll('.velha-dif') || [];
        if (!btns.length) return;

        // Habilitado antes da 1ª mexida e no fim da rodada; desabilitado após a 1ª mexida
        const jaHouveJogada = tabuleiro.some(v => v !== null);
        const bloquear = modo === 'cpu' && jaHouveJogada && !rodadaFinalizada;

        btns.forEach((btn) => {
            btn.disabled = bloquear;
        });
    }

    function podeDesistir() {
        if (!jogoAtivo || rodadaFinalizada) return false;
        const jogadasX = tabuleiro.filter(v => v === 'X').length;
        const jogadasO = tabuleiro.filter(v => v === 'O').length;
        return jogadasX >= 1 && jogadasO >= 1;
    }

    function atualizarBotaoDesistir() {
        const btn = overlay?.querySelector('#velha-desistir');
        if (!btn) return;

        const pode = podeDesistir();
        btn.disabled = !pode;
        btn.style.display = 'inline-flex';
    }

    function atualizarBotaoReset() {
        const btn = overlay?.querySelector('#velha-reset');
        if (!btn) return;

        if (modo !== 'pvp-online') {
            const ativo = !jogoAtivo || rodadaFinalizada;
            btn.disabled = !ativo;
            btn.classList.remove('aguardando', 'voto-oponente');
            btn.innerHTML = `<span class="velha-icone">🔄</span> Reiniciar Rodada`;
            return;
        }

        if (!rodadaFinalizada) {
            btn.disabled = true;
            btn.classList.remove('aguardando', 'voto-oponente');
            btn.innerHTML = `<span class="velha-icone">🔄</span> Reiniciar Rodada`;
            return;
        }

        if (resetVotoLocal) {
            btn.disabled = true;
            btn.classList.add('aguardando');
            btn.classList.remove('voto-oponente');
            btn.innerHTML = `<span class="velha-icone">⏳</span> Aguardando...`;
        } else if (resetVotoOponente) {
            btn.disabled = false;
            btn.classList.remove('aguardando');
            btn.classList.add('voto-oponente');
            btn.innerHTML = `<span class="velha-icone">🔄</span> Confirmar reset`;
        } else {
            btn.disabled = false;
            btn.classList.remove('aguardando');
            btn.classList.remove('voto-oponente');
            btn.innerHTML = `<span class="velha-icone">🔄</span> Reiniciar Rodada`;
        }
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
    return { init, abrir, fechar, initFirebase, destroy };
})();

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => JogoVelha.init());
} else {
    JogoVelha.init();
}
window.JogoVelha = JogoVelha;

