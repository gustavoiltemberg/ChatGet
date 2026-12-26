// docs/js/damas.js
import {
    doc, setDoc, onSnapshot, addDoc, collection, deleteDoc
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const JOGO_DOC = ["jogos", "damas_atual"];

// Peças: 0 = vazio | 1 = branca | 2 = dama branca | 3 = preta | 4 = dama preta
const criarTabuleiroInicial = () => {
    const tab = new Array(64).fill(0);
    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            if ((r + c) % 2 === 1) {
                if (r < 3) tab[r * 8 + c] = 3;      // Pretas em cima
                else if (r > 4) tab[r * 8 + c] = 1; // Brancas embaixo
            }
        }
    }
    return tab;
};

const ehBranca = (p) => p === 1 || p === 2;
const ehPreta  = (p) => p === 3 || p === 4;
const ehDama   = (p) => p === 2 || p === 4;
const pertenceAoTurno = (p, turno) => (turno === "brancas" ? ehBranca(p) : ehPreta(p));
const ehInimiga       = (p, turno) => (turno === "brancas" ? ehPreta(p)  : ehBranca(p));
const dentro = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;

const formatarNome = (nome) => {
    if (!nome) return "Anônimo";
    return nome.charAt(0).toUpperCase() + nome.slice(1).toLowerCase();
};

// ================= EFEITOS SONOROS (WEB AUDIO API) =================
let audioCtxDamas = null;

const tocarSomDamas = (tipo) => {
    if (window.somAtivado === false) return;

    try {
        if (!audioCtxDamas) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            audioCtxDamas = new AudioCtx();
        }
        if (audioCtxDamas.state === "suspended") {
            audioCtxDamas.resume();
        }

        const agora = audioCtxDamas.currentTime;

        if (tipo === "mover") {
            const osc = audioCtxDamas.createOscillator();
            const gain = audioCtxDamas.createGain();
            osc.type = "triangle";
            osc.frequency.setValueAtTime(280, agora);
            osc.frequency.exponentialRampToValueAtTime(110, agora + 0.08);

            gain.gain.setValueAtTime(0.25, agora);
            gain.gain.exponentialRampToValueAtTime(0.001, agora + 0.09);

            osc.connect(gain);
            gain.connect(audioCtxDamas.destination);
            osc.start(agora);
            osc.stop(agora + 0.09);
        }
        else if (tipo === "dama") {
            const notas = [523.25, 659.25, 783.99, 1046.5];
            notas.forEach((freq, i) => {
                const osc = audioCtxDamas.createOscillator();
                const gain = audioCtxDamas.createGain();
                osc.type = "sine";
                osc.frequency.setValueAtTime(freq, agora + i * 0.07);

                gain.gain.setValueAtTime(0.2, agora + i * 0.07);
                gain.gain.exponentialRampToValueAtTime(0.001, agora + i * 0.07 + 0.22);

                osc.connect(gain);
                gain.connect(audioCtxDamas.destination);
                osc.start(agora + i * 0.07);
                osc.stop(agora + i * 0.07 + 0.22);
            });
        }
        else if (tipo === "vitoria") {
            const notas = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
            const tempos = [0, 0.11, 0.22, 0.33, 0.50, 0.64];
            const duracoes = [0.12, 0.12, 0.12, 0.16, 0.13, 0.45];

            notas.forEach((freq, i) => {
                const osc = audioCtxDamas.createOscillator();
                const gain = audioCtxDamas.createGain();
                osc.type = "triangle";
                osc.frequency.setValueAtTime(freq, agora + tempos[i]);

                gain.gain.setValueAtTime(0.25, agora + tempos[i]);
                gain.gain.exponentialRampToValueAtTime(0.001, agora + tempos[i] + duracoes[i]);

                osc.connect(gain);
                gain.connect(audioCtxDamas.destination);
                osc.start(agora + tempos[i]);
                osc.stop(agora + tempos[i] + duracoes[i]);
            });
        }
        else if (tipo === "desistir") {
            const notas = new Array(440, 330, 220);
            notas.forEach((freq, i) => {
                const osc = audioCtxDamas.createOscillator();
                const gain = audioCtxDamas.createGain();
                osc.type = "triangle";
                osc.frequency.setValueAtTime(freq, agora + i * 0.09);

                gain.gain.setValueAtTime(0.22, agora + i * 0.09);
                gain.gain.exponentialRampToValueAtTime(0.001, agora + i * 0.09 + 0.18);

                osc.connect(gain);
                gain.connect(audioCtxDamas.destination);
                osc.start(agora + i * 0.09);
                osc.stop(agora + i * 0.09 + 0.18);
            });
        }
            } catch (e) {
        console.warn("Áudio das damas bloqueado pelo navegador:", e);
    }
};

// ================= MOTOR DE REGRAS DAS DAMAS =================
const obterCapturasDaPeca = (tab, idx, turno) => {
    const peca = tab[idx];
    if (!pertenceAoTurno(peca, turno)) return [];

    const r0 = Math.floor(idx / 8);
    const c0 = idx % 8;
    const dirs = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
    const movimentos = [];

    if (!ehDama(peca)) {
        for (const [dr, dc] of dirs) {
            const rMeio = r0 + dr;
            const cMeio = c0 + dc;
            const rDest = r0 + dr * 2;
            const cDest = c0 + dc * 2;

            if (dentro(rDest, cDest) && dentro(rMeio, cMeio)) {
                const meio = tab[rMeio * 8 + cMeio];
                const dest = tab[rDest * 8 + cDest];
                if (ehInimiga(meio, turno) && dest === 0) {
                    movimentos.push({
                        from: idx,
                        to: rDest * 8 + cDest,
                        captured: rMeio * 8 + cMeio
                    });
                }
            }
        }
    } else {
        for (const [dr, dc] of dirs) {
            let r = r0 + dr;
            let c = c0 + dc;
            let inimigoIdx = -1;

            while (dentro(r, c)) {
                const atual = tab[r * 8 + c];
                if (atual === 0) {
                    if (inimigoIdx !== -1) {
                        movimentos.push({
                            from: idx,
                            to: r * 8 + c,
                            captured: inimigoIdx
                        });
                    }
                } else if (ehInimiga(atual, turno)) {
                    if (inimigoIdx !== -1) break;
                    inimigoIdx = r * 8 + c;
                } else {
                    break;
                }
                r += dr;
                c += dc;
            }
        }
    }
    return movimentos;
};

const obterMovimentosSimplesDaPeca = (tab, idx, turno) => {
    const peca = tab[idx];
    if (!pertenceAoTurno(peca, turno)) return [];

    const r0 = Math.floor(idx / 8);
    const c0 = idx % 8;
    const movimentos = [];

    if (!ehDama(peca)) {
        const dirFrente = turno === "brancas" ? -1 : 1;
        for (const dc of [-1, 1]) {
            const rDest = r0 + dirFrente;
            const cDest = c0 + dc;
            if (dentro(rDest, cDest) && tab[rDest * 8 + cDest] === 0) {
                movimentos.push({ from: idx, to: rDest * 8 + cDest, captured: null });
            }
        }
    } else {
        for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
            let r = r0 + dr;
            let c = c0 + dc;
            while (dentro(r, c) && tab[r * 8 + c] === 0) {
                movimentos.push({ from: idx, to: r * 8 + c, captured: null });
                r += dr;
                c += dc;
            }
        }
    }
    return movimentos;
};

const obterTodosMovimentosValidos = (tab, turno, pecaForcada = null) => {
    const indices = pecaForcada !== null
        ? [pecaForcada]
        : Array.from({ length: 64 }, (_, i) => i);

    let capturas = [];
    for (const i of indices) {
        if (pertenceAoTurno(tab[i], turno)) {
            capturas = capturas.concat(obterCapturasDaPeca(tab, i, turno));
        }
    }
    if (capturas.length > 0) return capturas;
    if (pecaForcada !== null) return [];

    let simples = [];
    for (const i of indices) {
        if (pertenceAoTurno(tab[i], turno)) {
            simples = simples.concat(obterMovimentosSimplesDaPeca(tab, i, turno));
        }
    }
    return simples;
};

// ================= INJEÇÃO DE ESTILOS (MODAL + PiP ARRASTÁVEL) =================
const injetarEstilosDamas = () => {
    if (document.getElementById("damas-styles")) return;
    const style = document.createElement("style");
    style.id = "damas-styles";
    style.textContent = `
        .damas-modal {
            display: none;
            position: fixed;
            inset: 0;
            background: rgba(0, 0, 0, 0.78);
            z-index: 200;
            align-items: center;
            justify-content: center;
            padding: 12px;
        }
        .damas-modal.show { display: flex; }
        .damas-box {
            background: #1e1e1e;
            color: #f2f2f2;
            border: 1px solid #3a3a3a;
            border-radius: 12px;
            padding: 16px;
            width: 100%;
            max-width: 400px;
            box-shadow: 0 12px 32px rgba(0,0,0,0.6);
            display: flex;
            flex-direction: column;
            gap: 12px;
            position: relative;
        }
        .damas-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-bottom: 1px solid #333;
            padding-bottom: 8px;
        }
        .damas-header h3 { font-size: 1.05rem; margin: 0; }
        .damas-header-actions {
            display: flex;
            align-items: center;
            gap: 6px;
        }
        .damas-minimize {
            background: transparent;
            color: #aaa;
            border: none;
            border-radius: 10px;
            width: 34px;
            height: 34px;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            padding: 0;
            transition: color 0.2s ease, transform 0.15s ease;
            -webkit-tap-highlight-color: transparent;
        }
        .damas-minimize svg {
            display: block;
            width: 16px;
            height: 16px;
            pointer-events: none;
        }
        .damas-minimize:hover {
            color: #fff;
            transform: scale(1.06);
        }
        .damas-minimize:active {
            transform: scale(0.94);
        }
        .damas-close {
            background: none;
            border: none;
            color: #aaa;
            font-size: 1.5rem;
            cursor: pointer;
            line-height: 1;
            width: 34px;
            height: 34px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
        }
        .damas-close:hover { color: #fff; }
        .damas-players {
            display: flex;
            justify-content: space-between;
            gap: 8px;
            font-size: 0.82rem;
        }
        .damas-player-card {
            flex: 1;
            background: #282828;
            padding: 8px;
            border-radius: 8px;
            border: 2px solid transparent;
            text-align: center;
        }
        .damas-player-card.active {
            border-color: cadetblue;
            background: #233335;
        }
        .damas-status {
            text-align: center;
            font-size: 0.85rem;
            font-weight: 600;
            padding: 6px 10px;
            background: #262626;
            border-radius: 6px;
            color: #9be7ea;
        }
        .damas-board {
            display: grid;
            grid-template-columns: repeat(8, 1fr);
            grid-template-rows: repeat(8, 1fr);
            width: min(82vw, 352px);
            height: min(82vw, 352px);
            aspect-ratio: 1 / 1;
            margin: 0 auto;
            border: 3px solid #444;
            border-radius: 6px;
            overflow: hidden;
            user-select: none;
        }
        .damas-cell {
            display: flex;
            align-items: center;
            justify-content: center;
            position: relative;
            min-width: 0;
            min-height: 0;
            overflow: hidden;
        }
        .damas-cell.light { background: #e8dcc8; }
        .damas-cell.dark { background: #5c4033; }
        .damas-cell.valid-move { cursor: pointer; }
        .damas-cell.valid-move::after {
            content: "";
            width: 34%;
            height: 34%;
            border-radius: 50%;
            background: rgba(46, 204, 113, 0.85);
            box-shadow: 0 0 8px #2ecc71;
        }
        .damas-piece {
            width: 78%;
            height: 78%;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 1.45rem;
            line-height: 1;
            transition: transform 0.15s, box-shadow 0.15s;
        }
        .damas-piece.white {
            background: radial-gradient(circle at 30% 30%, #ffffff, #cfd8dc);
            border: 2px solid #90a4ae;
            color: #b8860b;
            box-shadow: 0 3px 5px rgba(0,0,0,0.45);
        }
        .damas-piece.black {
            background: radial-gradient(circle at 30% 30%, #424242, #121212);
            border: 2px solid #757575;
            color: #ffd700;
            box-shadow: 0 3px 5px rgba(0,0,0,0.65);
        }
        .damas-piece.selectable {
            cursor: pointer;
            box-shadow: 0 0 0 3px #f1c40f;
        }
        .damas-piece.selected {
            transform: scale(1.12);
            box-shadow: 0 0 0 3px #2ecc71, 0 4px 10px rgba(0,0,0,0.6);
        }
        .damas-actions {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            justify-content: center;
        }
        .damas-btn {
            padding: 8px 12px;
            border: none;
            border-radius: 6px;
            font-size: 0.8rem;
            font-weight: 600;
            cursor: pointer;
            background: cadetblue;
            color: #fff;
            transition: 0.2s;
        }
        .damas-btn:hover { filter: brightness(1.1); }
        .damas-btn.danger { background: #c0392b; }
        .damas-btn.secondary { background: #444; }

        /* ================= MODO PiP ARRASTÁVEL (DAMAS) ================= */
        .damas-pip {
            position: fixed;
            right: 18px;
            bottom: 85px;
            width: 170px;
            border-radius: 14px;
            overflow: hidden;
            background: #1e1e1e;
            color: #f2f2f2;
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6);
            border: 2px solid rgba(255, 255, 255, 0.2);
            cursor: grab;
            z-index: 9998;
            display: none;
            flex-direction: column;
            opacity: 0;
            transform: translateY(12px) scale(0.96);
            transition: opacity 0.22s ease, transform 0.22s ease, box-shadow 0.2s ease, border-color 0.2s ease;
            touch-action: none;
            -webkit-user-select: none;
            user-select: none;
        }
        .damas-pip.show {
            display: flex;
            opacity: 1;
            transform: translateY(0) scale(1);
        }
        .damas-pip:hover {
            box-shadow: 0 14px 38px rgba(0, 0, 0, 0.75);
            border-color: cadetblue;
        }
        .damas-pip.minha-vez {
            border-color: #2ecc71;
            box-shadow: 0 0 16px rgba(46, 204, 113, 0.55);
        }
        .damas-pip.dragging {
            cursor: grabbing;
            transition: none;
            box-shadow: 0 18px 48px rgba(0, 0, 0, 0.85);
            border-color: rgba(255, 255, 255, 0.55);
            transform: scale(1.03);
        }
        .damas-pip-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 6px 8px;
            background: rgba(0, 0, 0, 0.45);
            font-size: 0.72rem;
            font-weight: 700;
            gap: 4px;
        }
        .damas-pip-title {
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            flex: 1;
        }
        .damas-pip-expand {
            background: transparent;
            border: none;
            color: #ccc;
            font-size: 0.85rem;
            cursor: pointer;
            padding: 0 2px;
            line-height: 1;
        }
        .damas-pip-expand:hover { color: #fff; }
        .damas-pip-board {
            display: grid;
            grid-template-columns: repeat(8, 1fr);
            grid-template-rows: repeat(8, 1fr);
            width: 100%;
            aspect-ratio: 1 / 1;
            pointer-events: none;
        }
        .damas-pip-cell {
            display: flex;
            align-items: center;
            justify-content: center;
        }
        .damas-pip-cell.light { background: #e8dcc8; }
        .damas-pip-cell.dark { background: #5c4033; }
        .damas-pip-piece {
            width: 74%;
            height: 74%;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 0.55rem;
            line-height: 1;
        }
        .damas-pip-piece.white {
            background: #f5f5f5;
            border: 1px solid #90a4ae;
            color: #b8860b;
        }
        .damas-pip-piece.black {
            background: #1c1c1c;
            border: 1px solid #757575;
            color: #ffd700;
        }
        .damas-pip-status {
            padding: 5px 8px;
            font-size: 0.68rem;
            font-weight: 600;
            text-align: center;
            background: #252525;
            color: #9be7ea;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        /* Temas no PiP */
        body.light-theme .damas-pip { background: #ffffff; color: #1c1e21; border-color: #ccd0d5; }
        body.light-theme .damas-pip-header { background: #f0f2f5; color: #1c1e21; }
        body.light-theme .damas-pip-status { background: #f7f8fa; color: #0f6b6e; }
        body.blue-theme .damas-pip { background: #e6f0ff; color: #0f2a4a; border-color: #b3d1ff; }
        body.blue-theme .damas-pip-header { background: #d0e2ff; color: #0f2a4a; }
        body.blue-theme .damas-pip-status { background: #ffffff; color: #0d6efd; }
        body.pink-theme .damas-pip { background: #fff0f3; color: #4a0e17; border-color: #ffb3c6; }
        body.pink-theme .damas-pip-header { background: #ffe0e6; color: #4a0e17; }
        body.pink-theme .damas-pip-status { background: #ffffff; color: #ff477e; }
        body.green-theme .damas-pip { background: #e8f8f0; color: #0a2e14; border-color: #a3e4c4; }
        body.green-theme .damas-pip-header { background: #d1f2e0; color: #0a2e14; }
        body.green-theme .damas-pip-status { background: #ffffff; color: #1e8449; }

                /* ================= ADAPTAÇÃO DO MODAL AOS TEMAS ================= */
        /* --- TEMA CLARO --- */
        body.light-theme .damas-box { background: #ffffff; color: #1c1e21; border-color: #e5e5e5; }
        body.light-theme .damas-header { border-bottom-color: #e5e5e5; }
        body.light-theme .damas-minimize,
        body.light-theme .damas-close { color: #65676b; }
        body.light-theme .damas-minimize:hover,
        body.light-theme .damas-close:hover { color: #1c1e21; }
        body.light-theme .damas-player-card,
        body.light-theme .damas-status { background: #f7f8fa; color: #1c1e21; border: 1px solid #e5e5e5; }
        body.light-theme .damas-player-card.active { border-color: cadetblue; background: #e8f4f5; }
        body.light-theme .damas-status { color: #0f6b6e; }
        body.light-theme .damas-btn { background: cadetblue; color: #ffffff; }
        body.light-theme .damas-btn.secondary { background: #e4e6eb; color: #1c1e21; }
        body.light-theme .damas-btn.danger { background: #c0392b; color: #ffffff; }

        /* --- TEMA AZUL --- */
        body.blue-theme .damas-box { background: #e6f0ff; color: #0f2a4a; border-color: #b3d1ff; }
        body.blue-theme .damas-header { border-bottom-color: #b3d1ff; }
        body.blue-theme .damas-minimize,
        body.blue-theme .damas-close { color: #0a58ca; }
        body.blue-theme .damas-minimize:hover,
        body.blue-theme .damas-close:hover { color: #0f2a4a; }
        body.blue-theme .damas-player-card,
        body.blue-theme .damas-status { background: #ffffff; color: #0f2a4a; border: 1px solid #b3d1ff; }
        body.blue-theme .damas-player-card.active { border-color: #0d6efd; background: #d0e2ff; }
        body.blue-theme .damas-status { color: #0d6efd; }
        body.blue-theme .damas-btn { background: #0d6efd; color: #ffffff; }
        body.blue-theme .damas-btn.secondary { background: #ffffff; color: #0d6efd; border: 1px solid #b3d1ff; }
        body.blue-theme .damas-btn.danger { background: #c0392b; color: #ffffff; }

        /* --- TEMA ROSA --- */
        body.pink-theme .damas-box { background: #fff0f3; color: #4a0e17; border-color: #ffb3c6; }
        body.pink-theme .damas-header { border-bottom-color: #ffb3c6; }
        body.pink-theme .damas-minimize,
        body.pink-theme .damas-close { color: #d6336c; }
        body.pink-theme .damas-minimize:hover,
        body.pink-theme .damas-close:hover { color: #4a0e17; }
        body.pink-theme .damas-player-card,
        body.pink-theme .damas-status { background: #ffffff; color: #4a0e17; border: 1px solid #ffb3c6; }
        body.pink-theme .damas-player-card.active { border-color: #ff477e; background: #ffe0e6; }
        body.pink-theme .damas-status { color: #ff477e; }
        body.pink-theme .damas-btn { background: #ff477e; color: #ffffff; }
        body.pink-theme .damas-btn.secondary { background: #ffffff; color: #ff477e; border: 1px solid #ffb3c6; }
        body.pink-theme .damas-btn.danger { background: #c0392b; color: #ffffff; }

        /* --- TEMA VERDE --- */
        body.green-theme .damas-box { background: #e8f8f0; color: #0a2e14; border-color: #a3e4c4; }
        body.green-theme .damas-header { border-bottom-color: #a3e4c4; }
        body.green-theme .damas-minimize,
        body.green-theme .damas-close { color: #1e8449; }
        body.green-theme .damas-minimize:hover,
        body.green-theme .damas-close:hover { color: #0a2e14; }
        body.green-theme .damas-player-card,
        body.green-theme .damas-status { background: #ffffff; color: #0a2e14; border: 1px solid #a3e4c4; }
        body.green-theme .damas-player-card.active { border-color: #2ecc71; background: #d1f2e0; }
        body.green-theme .damas-status { color: #1e8449; }
        body.green-theme .damas-btn { background: #2ecc71; color: #ffffff; }
        body.green-theme .damas-btn.secondary { background: #ffffff; color: #1e8449; border: 1px solid #a3e4c4; }
        body.green-theme .damas-btn.danger { background: #c0392b; color: #ffffff; }

        
        @media (max-width: 600px) {
            .damas-minimize {
                width: 40px;
                height: 40px;
                border-radius: 12px;
            }
            .damas-minimize svg {
                width: 18px;
                height: 18px;
            }
            .damas-pip {
                width: 132px;
                right: 10px;
                bottom: 82px;
                border-radius: 12px;
            }
            .damas-pip-status {
                font-size: 0.62rem;
                padding: 4px 6px;
            }
        }
    `;
    document.head.appendChild(style);
};

// ================= INICIALIZAÇÃO E INTERFACE =================
let unsubDamas = null;

export const iniciarJogoDamas = (db, user) => {
    injetarEstilosDamas();

    let modoPipDamas = false;
    let estadoAtual = null;

    const nomeUsuario = user?.name || "Anônimo";
    const idUsuario   = user?.id   || "";

    // 1. Botão no cabeçalho do chat
    const headerScroll = document.querySelector(".chat__header-scroll");
    if (headerScroll && !document.getElementById("btn-open-damas")) {
        const btnOpen = document.createElement("button");
        btnOpen.id = "btn-open-damas";
        btnOpen.className = "btn-edit-name";
        btnOpen.textContent = "♟️";
        btnOpen.title = "Abrir jogo de Damas";
        headerScroll.insertBefore(btnOpen, headerScroll.firstChild);
        btnOpen.addEventListener("click", () => {
            sessionStorage.setItem("damas-estado-ui", "modal"); // ✅
            sairModoPipDamas();
        });
    }

    // 2. Modal do tabuleiro
    if (!document.getElementById("damas-modal")) {
        const modal = document.createElement("div");
        modal.id = "damas-modal";
        modal.className = "damas-modal";
        modal.innerHTML = `
            <div class="damas-box">
                <div class="damas-header">
                    <h3>♟️ Damas Ao Vivo</h3>
                    <div class="damas-header-actions">
                        <button type="button" class="damas-minimize" id="damas-minimize-btn" title="Minimizar (Picture-in-Picture)" aria-label="Minimizar jogo">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                <line x1="5" y1="12" x2="19" y2="12"></line>
                            </svg>
                        </button>
                        <button type="button" class="damas-close" id="damas-close-btn" aria-label="Fechar">&times;</button>
                    </div>
                </div>
                <div class="damas-players">
                    <div class="damas-player-card" id="card-brancas">⚪ Brancas: <strong>Livre</strong></div>
                    <div class="damas-player-card" id="card-pretas">⚫ Pretas: <strong>Livre</strong></div>
                </div>
                <div class="damas-status" id="damas-status-text">Carregando tabuleiro...</div>
                <div class="damas-board" id="damas-board"></div>
                <div class="damas-actions" id="damas-actions"></div>
            </div>
        `;
        document.body.appendChild(modal);

        document.getElementById("damas-minimize-btn").addEventListener("click", () => {
            entrarModoPipDamas();
        });

        document.getElementById("damas-close-btn").addEventListener("click", () => {
            modal.classList.remove("show");
            modoPipDamas = false;
            sessionStorage.removeItem("damas-estado-ui"); // ✅ 
            document.getElementById("damas-pip")?.classList.remove("show");
            document.body.style.overflow = "";
        });

        // ✅ Clique fora: SEMPRE minimiza para PiP (nunca fecha sozinho)
        modal.addEventListener("click", (e) => {
            if (e.target !== modal) return;
            e.stopPropagation();
            entrarModoPipDamas();
        });
    }

    // 3. Janela flutuante PiP arrastável
    if (!document.getElementById("damas-pip")) {
        const pip = document.createElement("div");
        pip.id = "damas-pip";
        pip.className = "damas-pip";
        pip.setAttribute("role", "button");
        pip.setAttribute("aria-label", "Voltar para o jogo de Damas");
        pip.title = "Clique para expandir • Arraste para mover";
        pip.innerHTML = `
            <div class="damas-pip-header">
                <span class="damas-pip-title">♟️ Damas</span>
                <button type="button" class="damas-pip-expand" title="Expandir">⤢</button>
            </div>
            <div class="damas-pip-board" id="damas-pip-board"></div>
            <div class="damas-pip-status" id="damas-pip-status">Aguardando...</div>
        `;
        document.body.appendChild(pip);
        restaurarPosicaoPipDamas(pip);
        configurarDragPipDamas(pip);

        pip.addEventListener("click", () => {
            if (pip.dataset.arrastou === "1") {
                pip.dataset.arrastou = "0";
                return;
            }
            sairModoPipDamas();
        });
    }

    // ---------- FUNÇÕES PiP ----------
    function entrarModoPipDamas() {
        const modal = document.getElementById("damas-modal");
        const pip = document.getElementById("damas-pip");
        if (!modal || !pip) return;
        modoPipDamas = true;
        sessionStorage.setItem("damas-estado-ui", "pip"); // ✅ 
        modal.classList.remove("show");
        document.body.style.overflow = "";
        pip.classList.add("show");
        renderizar();
    }

    function sairModoPipDamas() {
        const modal = document.getElementById("damas-modal");
        const pip = document.getElementById("damas-pip");
        if (!modal) return;
        modoPipDamas = false;
        sessionStorage.setItem("damas-estado-ui", "modal"); // ✅ 
        if (pip) pip.classList.remove("show");
        modal.classList.add("show");
        document.body.style.overflow = "hidden";
        renderizar();
    }

    function configurarDragPipDamas(pipBox) {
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
                    localStorage.setItem("damas-pip-posicao", JSON.stringify({ left: rect.left, top: rect.top }));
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

    function restaurarPosicaoPipDamas(pipBox) {
        try {
            const salvo = localStorage.getItem("damas-pip-posicao");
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

    const anunciarNoChat = async (texto) => {
        try {
            await addDoc(collection(db, "mensagens"), {
                isSystem: true,
                content: `♟️ ${texto}`,
                timestamp: Date.now()
            });
        } catch (e) {
            console.warn("Aviso damas:", e);
        }
    };

    // Estado local
    let selectedIdx = null;
    const jogoRef = doc(db, ...JOGO_DOC);

    const salvarEstado = async (novoEstado) => {
        try {
            await setDoc(jogoRef, novoEstado);
        } catch (e) {
            console.error("Erro ao salvar estado das damas:", e);
        }
    };

    const executarMovimento = async (mov) => {
        if (!estadoAtual) return;
        const tab = [...estadoAtual.board];
        const turno = estadoAtual.turn;
        const peca = tab[mov.from];

        tab[mov.from] = 0;
        if (mov.captured !== null) tab[mov.captured] = 0;
        tab[mov.to] = peca;

        let proximasCapturas = [];
        if (mov.captured !== null) {
            proximasCapturas = obterCapturasDaPeca(tab, mov.to, turno);
        }

        if (proximasCapturas.length > 0) {
            selectedIdx = mov.to;
            await salvarEstado({
                ...estadoAtual,
                board: tab,
                mustContinueFrom: mov.to
            });
            return;
        }

        const rDest = Math.floor(mov.to / 8);
        if (peca === 1 && rDest === 0) tab[mov.to] = 2;
        if (peca === 3 && rDest === 7) tab[mov.to] = 4;

        const proximoTurno = turno === "brancas" ? "pretas" : "brancas";
        const movsAdversario = obterTodosMovimentosValidos(tab, proximoTurno);
        selectedIdx = null;

        if (movsAdversario.length === 0) {
            const vencedorNome = turno === "brancas" ? estadoAtual.whiteName : estadoAtual.blackName;
            const perdedorNome = turno === "brancas" ? estadoAtual.blackName : estadoAtual.whiteName;
            await salvarEstado({
                ...estadoAtual,
                board: tab,
                status: "finalizado",
                winner: vencedorNome,
                mustContinueFrom: null
            });
            await anunciarNoChat(
                `${formatarNome(vencedorNome)} venceu ${formatarNome(perdedorNome)} nas Damas! 🏆`
            );
            return;
        }

        await salvarEstado({
            ...estadoAtual,
            board: tab,
            turn: proximoTurno,
            mustContinueFrom: null
        });
    };

    const renderizar = () => {
        const boardEl      = document.getElementById("damas-board");
        const statusEl     = document.getElementById("damas-status-text");
        const actionsEl    = document.getElementById("damas-actions");
        const cardBrancas  = document.getElementById("card-brancas");
        const cardPretas   = document.getElementById("card-pretas");
        const pipEl        = document.getElementById("damas-pip");
        const pipBoardEl   = document.getElementById("damas-pip-board");
        const pipStatusEl  = document.getElementById("damas-pip-status");

        if (!boardEl) return;

        const st = estadoAtual || {
            status: "aguardando",
            whiteId: "",
            whiteName: "",
            blackId: "",
            blackName: "",
            turn: "brancas",
            board: criarTabuleiroInicial(),
            mustContinueFrom: null,
            winner: ""
        };

        const souBrancas = st.whiteId === idUsuario;
        const souPretas  = st.blackId === idUsuario;
        const minhaCor   = souBrancas ? "brancas" : souPretas ? "pretas" : null;
        const minhaVez   = st.status === "jogando" && minhaCor === st.turn;

        // Cartões dos jogadores
        cardBrancas.innerHTML = `⚪ Brancas: <strong>${st.whiteName ? formatarNome(st.whiteName) : "Livre"}</strong>`;
        cardPretas.innerHTML  = `⚫ Pretas: <strong>${st.blackName  ? formatarNome(st.blackName)  : "Livre"}</strong>`;
        cardBrancas.classList.toggle("active", st.status === "jogando" && st.turn === "brancas");
        cardPretas.classList.toggle("active",  st.status === "jogando" && st.turn === "pretas");

        // Status textual (Modal + PiP)
        let textoStatus = "";
        let textoPip = "";
        if (st.status === "aguardando") {
            const ninguemNaMesa = !st.whiteId && !st.blackId;
            textoStatus = ninguemNaMesa
                ? "Escolha uma cor para entrar na mesa..."
                : "Aguardando jogadores entrarem na mesa...";
            textoPip = ninguemNaMesa
                ? "Escolha uma cor..."
                : "Aguardando oponente...";
        } else if (st.status === "finalizado") {
            textoStatus = `🏆 Vitória de ${formatarNome(st.winner)}!`;
            textoPip = `🏆 ${formatarNome(st.winner)} venceu!`;
        } else {
            const nomeVez = st.turn === "brancas" ? st.whiteName : st.blackName;
            textoStatus = minhaVez
                ? (st.mustContinueFrom !== null
                    ? "🔥 Sua vez: continue a captura!"
                    : "🟢 Sua vez de jogar!")
                : `⏳ Vez de ${formatarNome(nomeVez)} (${st.turn})`;
            textoPip = minhaVez ? "🟢 Sua vez!" : `⏳ Vez de ${formatarNome(nomeVez)}`;
        }
        statusEl.textContent = textoStatus;
        if (pipStatusEl) pipStatusEl.textContent = textoPip;
        if (pipEl) pipEl.classList.toggle("minha-vez", minhaVez);

        // Movimentos válidos
        const todosMovs = minhaVez
            ? obterTodosMovimentosValidos(st.board, st.turn, st.mustContinueFrom)
            : [];
        const pecasMoviveis = new Set(todosMovs.map((m) => m.from));

        if (st.mustContinueFrom !== null && minhaVez) {
            selectedIdx = st.mustContinueFrom;
        }
        if (selectedIdx !== null && !pecasMoviveis.has(selectedIdx)) {
            selectedIdx = null;
        }

        const destinosValidos = selectedIdx !== null
            ? todosMovs.filter((m) => m.from === selectedIdx)
            : [];

        // Desenha as 64 casas (Modal + Mini-tabuleiro PiP)
        boardEl.innerHTML = "";
        if (pipBoardEl) pipBoardEl.innerHTML = "";

        const ordem = Array.from({ length: 64 }, (_, i) => (souPretas ? 63 - i : i));

        for (const idx of ordem) {
            const r = Math.floor(idx / 8);
            const c = idx % 8;
            const corCasa = (r + c) % 2 === 1 ? "dark" : "light";
            const peca = st.board[idx];

            // 1. Casa do modal principal
            const cell = document.createElement("div");
            cell.className = `damas-cell ${corCasa}`;

            const movDestino = destinosValidos.find((m) => m.to === idx);
            if (movDestino) {
                cell.classList.add("valid-move");
                cell.addEventListener("click", () => {
                    executarMovimento(movDestino).catch(console.error);
                });
            }

            if (peca !== 0) {
                const pieceEl = document.createElement("div");
                pieceEl.className = `damas-piece ${ehBranca(peca) ? "white" : "black"}`;
                if (ehDama(peca)) pieceEl.textContent = "👑";

                if (minhaVez && pecasMoviveis.has(idx)) {
                    pieceEl.classList.add("selectable");
                    if (selectedIdx === idx) pieceEl.classList.add("selected");
                    pieceEl.addEventListener("click", (e) => {
                        e.stopPropagation();
                        if (st.mustContinueFrom !== null) {
                            selectedIdx = st.mustContinueFrom;
                        } else {
                            selectedIdx = selectedIdx === idx ? null : idx;
                        }
                        renderizar();
                    });
                }
                cell.appendChild(pieceEl);
            }
            boardEl.appendChild(cell);

            // 2. Casa do mini-tabuleiro PiP
            if (pipBoardEl) {
                const pipCell = document.createElement("div");
                pipCell.className = `damas-pip-cell ${corCasa}`;
                if (peca !== 0) {
                    const pipPiece = document.createElement("div");
                    pipPiece.className = `damas-pip-piece ${ehBranca(peca) ? "white" : "black"}`;
                    if (ehDama(peca)) pipPiece.textContent = "👑";
                    pipCell.appendChild(pipPiece);
                }
                pipBoardEl.appendChild(pipCell);
            }
        }

        // Botões de ação
        actionsEl.innerHTML = "";

        if (st.status === "aguardando") {
            if (!st.whiteId && !souPretas) {
                const btnB = document.createElement("button");
                btnB.className = "damas-btn";
                btnB.textContent = "⚪ Jogar de Brancas";
                btnB.onclick = async () => {
                    const prontos = !!st.blackId;
                    await salvarEstado({
                        ...st,
                        whiteId: idUsuario,
                        whiteName: nomeUsuario,
                        status: prontos ? "jogando" : "aguardando",
                        board: criarTabuleiroInicial(),
                        turn: "brancas"
                    });
                    if (prontos) {
                        await anunciarNoChat(
                            `Partida de Damas iniciada: ${formatarNome(nomeUsuario)} (⚪) vs ${formatarNome(st.blackName)} (⚫)!`
                        );
                    }
                };
                actionsEl.appendChild(btnB);
            }
            if (!st.blackId && !souBrancas) {
                const btnP = document.createElement("button");
                btnP.className = "damas-btn";
                btnP.textContent = "⚫ Jogar de Pretas";
                btnP.onclick = async () => {
                    const prontos = !!st.whiteId;
                    await salvarEstado({
                        ...st,
                        blackId: idUsuario,
                        blackName: nomeUsuario,
                        status: prontos ? "jogando" : "aguardando",
                        board: criarTabuleiroInicial(),
                        turn: "brancas"
                    });
                    if (prontos) {
                        await anunciarNoChat(
                            `Partida de Damas iniciada: ${formatarNome(st.whiteName)} (⚪) vs ${formatarNome(nomeUsuario)} (⚫)!`
                        );
                    }
                };
                actionsEl.appendChild(btnP);
            }
            if (souBrancas || souPretas) {
                const btnSairMesa = document.createElement("button");
                btnSairMesa.className = "damas-btn secondary";
                btnSairMesa.textContent = "Sair da mesa";
                btnSairMesa.onclick = async () => {
                    const novoStatus = st.status === "jogando" ? "aguardando" : st.status;
                    await salvarEstado({
                        ...st,
                        whiteId:   souBrancas ? "" : st.whiteId,
                        whiteName: souBrancas ? "" : st.whiteName,
                        blackId:   souPretas  ? "" : st.blackId,
                        blackName: souPretas  ? "" : st.blackName,
                        status:    novoStatus,
                        turn: "brancas",
                        mustContinueFrom: null
                    });
                };
                actionsEl.appendChild(btnSairMesa);
            }
        }

        if (st.status === "jogando" && (souBrancas || souPretas)) {
            const btnDesistir = document.createElement("button");
            btnDesistir.className = "damas-btn danger";
            btnDesistir.textContent = "🏳️ Desistir";
            btnDesistir.onclick = async () => {
                if (!confirm("Tem certeza que deseja desistir da partida?")) return;
                const vencedor = souBrancas ? st.blackName : st.whiteName;
                await salvarEstado({
                    ...st,
                    status: "finalizado",
                    winner: vencedor,
                    desistiu: true,
                    mustContinueFrom: null
                });
                await anunciarNoChat(
                    `${formatarNome(nomeUsuario)} desistiu! ${formatarNome(vencedor)} venceu nas Damas! 🏆`
                );
            };
            actionsEl.appendChild(btnDesistir);
        }

        if (st.status === "jogando" && (souBrancas || souPretas)) {
            const btnSairMesa = document.createElement("button");
            btnSairMesa.className = "damas-btn secondary";
            btnSairMesa.textContent = "Sair da mesa";
            btnSairMesa.onclick = async () => {
                const vencedor = souBrancas ? st.blackName : st.whiteName;
                await salvarEstado({
                    ...st,
                    whiteId:   souBrancas ? "" : st.whiteId,
                    whiteName: souBrancas ? "" : st.whiteName,
                    blackId:   souPretas  ? "" : st.blackId,
                    blackName: souPretas  ? "" : st.blackName,
                    status:    "finalizado",
                    winner:    vencedor,
                    desistiu:  true,
                    mustContinueFrom: null
                });
                await anunciarNoChat(
                    `${formatarNome(nomeUsuario)} saiu da partida. ${formatarNome(vencedor)} venceu nas Damas! 🏆`
                );
            };
            actionsEl.appendChild(btnSairMesa);
        }

        if (st.status === "finalizado" || user?.isAdmin || user?.isModerator || user?.isGuardian || user?.isHelper) {
            const btnReset = document.createElement("button");
            btnReset.className = "damas-btn secondary";
            btnReset.textContent = "🔄 Nova Mesa";
            btnReset.onclick = async () => {
                selectedIdx = null;
                try {
                    await deleteDoc(jogoRef);
                } catch (e) {
                    console.error("Erro ao resetar mesa:", e);
                }
            };
            actionsEl.appendChild(btnReset);
        }
    };

    // Listener em tempo real com detecção de sons
    if (unsubDamas) unsubDamas();
    unsubDamas = onSnapshot(
        jogoRef,
        (docSnap) => {
            const estadoAnterior = estadoAtual;
            const novoEstado = docSnap.exists() ? docSnap.data() : null;

            if (estadoAnterior && novoEstado) {
                if (estadoAnterior.status === "jogando" && novoEstado.status === "finalizado" && novoEstado.winner) {
                    tocarSomDamas(novoEstado.desistiu ? "desistir" : "vitoria");
                }
                else if (Array.isArray(estadoAnterior.board) && Array.isArray(novoEstado.board)) {
                    const damasAntes = estadoAnterior.board.filter((p) => p === 2 || p === 4).length;
                    const damasDepois = novoEstado.board.filter((p) => p === 2 || p === 4).length;
                    if (damasDepois > damasAntes) {
                        tocarSomDamas("dama");
                    } else if (estadoAnterior.board.join(",") !== novoEstado.board.join(",")) {
                        tocarSomDamas("mover");
                    }
                }
            }

            estadoAtual = novoEstado;

            // ✅ Restaura o jogo após F5 tanto no modo PiP quanto no Modal Grande
            const uiSalva = sessionStorage.getItem("damas-estado-ui");
            if (uiSalva && !modoPipDamas && !document.getElementById("damas-modal")?.classList.contains("show")) {
                if (novoEstado && (novoEstado.status === "jogando" || novoEstado.status === "aguardando")) {
                    if (uiSalva === "pip") {
                        entrarModoPipDamas();
                        return;
                    } else if (uiSalva === "modal") {
                        sairModoPipDamas();
                        return;
                    }
                } else {
                    sessionStorage.removeItem("damas-estado-ui");
                }
            }

            renderizar();
        },
        (err) => {
            console.error("Erro no listener das damas:", err);
        }
    );
};