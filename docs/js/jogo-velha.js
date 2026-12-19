// ============================================================
// JOGO DA VELHA (TIC-TAC-TOE) - Módulo Autônomo
// ============================================================
// Integra-se automaticamente ao botão #btn-open-velha.
// Regras de início:
//   - Modo CPU: X (jogador humano) sempre começa.
//   - Modo PvP: primeira partida sorteada (X ou O);
//               nas seguintes, quem venceu começa;
//               em empate, alterna quem inicia.
// ============================================================

const JogoVelha = (() => {
    // ---------- ESTADO ----------
    let tabuleiro = Array(9).fill(null);
    let jogadorAtual = 'X';
    let jogoAtivo = true;
    let modo = 'pvp'; // 'pvp' | 'cpu'
    let placar = { X: 0, O: 0, empates: 0 };
    let overlay = null;
    let celulas = [];
    let dificuldade = 'medio'; // 'facil' | 'medio' | 'dificil'

    // Controle de quem inicia no PvP
    let proximoIniciantePvP = null; // null = ainda não sorteado
    let primeiraPartidaPvP = true;

    // Combinações vencedoras
    const LINHAS = [
        [0, 1, 2], [3, 4, 5], [6, 7, 8], // linhas
        [0, 3, 6], [1, 4, 7], [2, 5, 8], // colunas
        [0, 4, 8], [2, 4, 6]             // diagonais
    ];

    // ---------- SONS ----------
    function tocarSom(nome) {
        try {
            if (window.somAtivo === false) return;
            const audio = new Audio(`./sounds/${nome}.mp3`);
            audio.volume = 0.5;
            audio.play().catch(() => {});
        } catch (_) { /* silencioso */ }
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
        btn.textContent = '#'; // ✅ símbolo no padrão do projeto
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
                    <button type="button" class="velha-modo ativo" data-modo="pvp">👥 2 Jogadores</button>
                    <button type="button" class="velha-modo" data-modo="cpu">🤖 vs CPU</button>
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

                <div class="velha-status" id="velha-status">Vez de X</div>

                <div class="velha-tabuleiro" id="velha-tabuleiro" role="grid" aria-label="Tabuleiro do Jogo da Velha">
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
            </div>
        `;

        document.body.appendChild(overlay);

        // Referências
        celulas = Array.from(overlay.querySelectorAll('.velha-celula'));

        // Eventos
        overlay.querySelector('#velha-close').addEventListener('click', fechar);
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) fechar();
        });

        celulas.forEach(cel => {
            cel.addEventListener('click', () => jogar(parseInt(cel.dataset.index, 10)));
        });

        overlay.querySelector('#velha-reset').addEventListener('click', () => {
            tocarSom('entrou');
            novaRodada();
        });

        overlay.querySelector('#velha-zerar').addEventListener('click', () => {
            placar = { X: 0, O: 0, empates: 0 };
            atualizarPlacar();
            novaRodada();
        });

        overlay.querySelectorAll('.velha-modo').forEach(btn => {
            btn.addEventListener('click', () => {
                overlay.querySelectorAll('.velha-modo').forEach(b => b.classList.remove('ativo'));
                btn.classList.add('ativo');
                modo = btn.dataset.modo;
                overlay.querySelector('#velha-dificuldade').style.display =
                    modo === 'cpu' ? 'flex' : 'none';

                // ✅ Ao entrar no PvP, faz novo sorteio na próxima rodada
                if (modo === 'pvp') {
                    primeiraPartidaPvP = true;
                    proximoIniciantePvP = null;
                }

                novaRodada();
            });
        });

        overlay.querySelectorAll('.velha-dif').forEach(btn => {
            btn.addEventListener('click', () => {
                overlay.querySelectorAll('.velha-dif').forEach(b => b.classList.remove('ativo'));
                btn.classList.add('ativo');
                dificuldade = btn.dataset.dif;
                novaRodada();
            });
        });

        // Tecla ESC fecha
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && overlay.classList.contains('show')) fechar();
        });
    }

    // ---------- ABRIR / FECHAR ----------
    function abrir() {
        if (!overlay) criarOverlay();
        overlay.classList.add('show');
        document.body.style.overflow = 'hidden';
        novaRodada();
        tocarSom('entrou');
    }

    function fechar() {
        if (!overlay) return;
        overlay.classList.remove('show');
        document.body.style.overflow = '';
    }

    // ---------- LÓGICA DO JOGO ----------
    function novaRodada() {
        tabuleiro = Array(9).fill(null);
        jogoAtivo = true;

        // Limpa o tabuleiro visual
        celulas.forEach(cel => {
            cel.textContent = '';
            cel.classList.remove('velha-x', 'velha-o', 'velha-win');
            cel.disabled = false;
        });

        if (modo === 'cpu') {
            // CPU: X (humano) sempre começa
            jogadorAtual = 'X';
            atualizarStatus();
        } else {
            // PvP
            if (primeiraPartidaPvP) {
                jogadorAtual = Math.random() < 0.5 ? 'X' : 'O';
                proximoIniciantePvP = jogadorAtual === 'X' ? 'O' : 'X';
                primeiraPartidaPvP = false;

                // Mostra o sorteio por 1.5s
                const statusEl = overlay.querySelector('#velha-status');
                statusEl.textContent = `🎲 Sorteio: ${jogadorAtual} começa!`;
                statusEl.className = 'velha-status ' + (jogadorAtual === 'X' ? 'vez-x' : 'vez-o');

                setTimeout(() => {
                    if (jogoAtivo) atualizarStatus();
                }, 1500);
            } else {
                jogadorAtual = proximoIniciantePvP || 'X';
                atualizarStatus();
            }
        }
    }

    function jogar(index) {
        if (!jogoAtivo || tabuleiro[index] !== null) return;

        tabuleiro[index] = jogadorAtual;
        renderizarCelula(index, jogadorAtual);
        tocarSom('saiu');

        const vencedor = verificarVencedor();
        if (vencedor) {
            finalizar(vencedor);
            return;
        }

        if (tabuleiro.every(c => c !== null)) {
            finalizar('empate');
            return;
        }

        // Troca jogador
        jogadorAtual = jogadorAtual === 'X' ? 'O' : 'X';
        atualizarStatus();

        // Vez da CPU
        if (modo === 'cpu' && jogadorAtual === 'O') {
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

    function finalizar(resultado) {
        jogoAtivo = false;
        celulas.forEach(c => c.disabled = true);

        if (resultado === 'empate') {
            placar.empates++;
            atualizarPlacar();
            atualizarStatus('🤝 Empate!');
            tocarSom('mensagem');

            // PvP: em empate, alterna quem começa
            if (modo === 'pvp') {
                proximoIniciantePvP = jogadorAtual === 'X' ? 'O' : 'X';
            }
            return;
        }

        const { jogador, linha } = resultado;
        placar[jogador]++;
        atualizarPlacar();

        linha.forEach(i => celulas[i].classList.add('velha-win'));
        atualizarStatus(`🏆 ${jogador} venceu!`);
        tocarSom('mensagem');

        // PvP: quem venceu começa a próxima
        if (modo === 'pvp') {
            proximoIniciantePvP = jogador;
        }
    }

    function atualizarStatus(texto) {
        const el = overlay.querySelector('#velha-status');
        if (texto) {
            el.textContent = texto;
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

        const vazias = tabuleiro
            .map((v, i) => (v === null ? i : null))
            .filter(i => i !== null);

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

    // Minimax para a CPU (O)
    function melhorJogada(jogador) {
        let melhorScore = -Infinity;
        let melhorIndex = null;

        for (let i = 0; i < 9; i++) {
            if (tabuleiro[i] !== null) continue;
            tabuleiro[i] = jogador;
            const score = minimax(tabuleiro, 0, false);
            tabuleiro[i] = null;

            if (score > melhorScore) {
                melhorScore = score;
                melhorIndex = i;
            }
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

    function verificarVencedorEstado(estado) {
        for (const [a, b, c] of LINHAS) {
            if (estado[a] && estado[a] === estado[b] && estado[a] === estado[c]) {
                return estado[a];
            }
        }
        return null;
    }

    // ---------- API PÚBLICA ----------
    return { init, abrir, fechar };
})();

// Auto-inicializa quando o DOM estiver pronto
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => JogoVelha.init());
} else {
    JogoVelha.init();
}

// Expõe globalmente para debug/uso externo
window.JogoVelha = JogoVelha;