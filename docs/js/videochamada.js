// ============================================================
// CHAMADA DE VÍDEO P2P (WebRTC + Firestore signaling)
// + MODO PICTURE-IN-PICTURE (estilo Google Meet)
// + PiP ARRASTÁVEL (mouse + toque)
// + RECONEXÃO AUTOMÁTICA APÓS F5 (PiP e Modal Expandido)
// ============================================================

const VideoChamada = (() => {
    let db = null;
    let meuUser = null;
    let fsMod = null;
    let peerConnection = null;
    let localStream = null;
    let remoteStream = null;
    let salaAtual = null;
    let meuPapel = null; // 'caller' | 'callee'
    let unsubSala = null;
    let unsubConvites = null;
    let alvoAtual = null;
    let encerrando = false;

    // Controle de ICE e renegociação após F5
    let candidatosProcessados = new Set();
    let ultimaRenegociacaoProcessada = null;
    let ultimoAnswerProcessado = null;

    // UI — modal normal
    let overlay = null;
    let videoRemoto = null;
    let videoLocal = null;
    let statusEl = null;
    let btnAtender = null;
    let btnRecusar = null;
    let btnEncerrar = null;
    let btnMutar = null;
    let btnCamera = null;

    // UI — PiP (picture-in-picture)
    let pipBox = null;
    let pipVideo = null;
    let pipVideoLocal = null;
    let pipStatus = null;
    let pipBadge = null;
    let modoPip = false;

    const FIRESTORE_URL = "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

    const ICE_SERVERS = {
        iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' }
        ]
    };

    const getFs = () => {
        return fsMod
            ? Promise.resolve(fsMod)
            : import(FIRESTORE_URL).then((fs) => { fsMod = fs; return fs; });
    };

    // ==========================================================
    // PERSISTÊNCIA DE SESSÃO (F5)
    // ==========================================================

    function salvarEstadoVideo() {
        if (!salaAtual || !meuPapel) {
            sessionStorage.removeItem("video-chamada-estado");
            return;
        }
        try {
            sessionStorage.setItem("video-chamada-estado", JSON.stringify({
                salaAtual,
                meuPapel,
                alvoAtual,
                exibicao: modoPip ? 'pip' : 'modal'
            }));
        } catch (_) {}
    }

    function limparEstadoVideo() {
        sessionStorage.removeItem("video-chamada-estado");
        sessionStorage.removeItem("video-chamada-ativa");
    }

    // ==========================================================
    // INICIALIZAÇÃO
    // ==========================================================

    function init() {
        injetarBotao();
        criarOverlay();
        criarPipBox();
    }

    function injetarBotao() {
        if (document.getElementById('btn-open-video')) return;
        const scroll = document.querySelector('.chat__header-scroll');
        if (!scroll) return;

        const btn = document.createElement('button');
        btn.id = 'btn-open-video';
        btn.type = 'button';
        btn.className = 'btn-game';
        btn.title = 'Chamada de vídeo';
        btn.setAttribute('aria-label', 'Abrir chamada de vídeo');
        btn.textContent = '📹';
        btn.addEventListener('click', abrir);
        scroll.insertBefore(btn, scroll.firstChild);
    }

    function criarOverlay() {
        if (document.getElementById('video-overlay')) return;

        overlay = document.createElement('div');
        overlay.id = 'video-overlay';
        overlay.className = 'video-overlay';
        overlay.innerHTML = `
            <div class="video-modal" role="dialog" aria-modal="true">
                <div class="video-header">
                    <h2>Chamada de Vídeo</h2>
                    <div class="video-header-actions">
                        <button type="button" class="video-minimize" id="video-minimize"
                                title="Minimizar (Picture-in-Picture)" aria-label="Minimizar chamada">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                                 stroke="currentColor" stroke-width="2.5"
                                 stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                <line x1="5" y1="12" x2="19" y2="12"></line>
                            </svg>
                        </button>
                        <button type="button" class="video-close" id="video-close" aria-label="Fechar">&times;</button>
                    </div>
                </div>

                <div class="video-palco">
                    <video id="video-remoto" class="video-balao video-remoto" autoplay playsinline></video>
                    <video id="video-local" class="video-balao video-local" autoplay playsinline muted></video>
                </div>

                <div class="video-status" id="video-status">Escolha um adversário</div>

                <div class="video-adversarios" id="video-adversarios" style="display:none;">
                    <div class="video-adversarios-lista" id="video-adversarios-lista">
                        <div class="video-adversarios-vazio">Carregando...</div>
                    </div>
                </div>

                <div class="video-controles">
                    <button type="button" id="video-atender" style="display:none;">✅ Atender</button>
                    <button type="button" id="video-recusar" style="display:none;">❌ Recusar</button>
                    <button type="button" id="video-mutar" style="display:none;">🎤 Mudo</button>
                    <button type="button" id="video-camera" style="display:none;">📷 Câmera</button>
                    <button type="button" id="video-encerrar" style="display:none;">📴 Encerrar</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);

        videoRemoto = overlay.querySelector('#video-remoto');
        videoLocal = overlay.querySelector('#video-local');
        statusEl = overlay.querySelector('#video-status');
        btnAtender = overlay.querySelector('#video-atender');
        btnRecusar = overlay.querySelector('#video-recusar');
        btnEncerrar = overlay.querySelector('#video-encerrar');
        btnMutar = overlay.querySelector('#video-mutar');
        btnCamera = overlay.querySelector('#video-camera');

        overlay.querySelector('#video-close').addEventListener('click', fechar);
        overlay.querySelector('#video-minimize').addEventListener('click', entrarModoPip);

        overlay.addEventListener('click', (e) => {
            if (e.target !== overlay) return;
            e.stopPropagation();
            if (salaAtual) {
                entrarModoPip();
            } else {
                fechar();
            }
        });

        btnAtender.addEventListener('click', atenderChamada);
        btnRecusar.addEventListener('click', recusarChamada);
        btnEncerrar.addEventListener('click', () => encerrarChamada(false));
        btnMutar.addEventListener('click', toggleMudo);
        btnCamera.addEventListener('click', toggleCamera);

        videoRemoto.addEventListener('dblclick', () => {
            if (salaAtual && !modoPip) entrarModoPip();
        });
        videoRemoto.title = 'Duplo clique para minimizar (Picture-in-Picture)';
    }

    function criarPipBox() {
        if (document.getElementById('video-pip')) return;

        pipBox = document.createElement('div');
        pipBox.id = 'video-pip';
        pipBox.className = 'video-pip';
        pipBox.setAttribute('role', 'button');
        pipBox.setAttribute('aria-label', 'Voltar para a chamada de vídeo');
        pipBox.title = 'Clique para voltar à chamada • Arraste para mover';
        pipBox.innerHTML = `
            <div class="video-pip-videos">
                <video class="video-pip-remoto" id="video-pip-remoto" autoplay playsinline></video>
                <video class="video-pip-local" id="video-pip-local" autoplay playsinline muted></video>
            </div>
            <div class="video-pip-overlay">
                <span class="video-pip-badge" id="video-pip-badge">📹</span>
                <span class="video-pip-status" id="video-pip-status">Chamada ativa</span>
            </div>
        `;
        document.body.appendChild(pipBox);

        pipVideo = pipBox.querySelector('#video-pip-remoto');
        pipVideoLocal = pipBox.querySelector('#video-pip-local');
        pipStatus = pipBox.querySelector('#video-pip-status');
        pipBadge = pipBox.querySelector('#video-pip-badge');

        restaurarPosicaoPip();
        configurarDragPip();

        pipBox.addEventListener('click', () => {
            if (pipBox.dataset.arrastou === '1') {
                pipBox.dataset.arrastou = '0';
                return;
            }
            sairModoPip();
        });
    }

    // ==========================================================
    // ARRASTAR / SOLTAR O PiP
    // ==========================================================

    function configurarDragPip() {
        let arrastando = false;
        let moveu = false;
        let startX = 0, startY = 0;
        let origLeft = 0, origTop = 0;
        let pointerId = null;

        const getRect = () => pipBox.getBoundingClientRect();

        const iniciarDrag = (clientX, clientY, id) => {
            if (document.elementFromPoint(clientX, clientY)?.closest('.video-pip-encerrar')) return;

            arrastando = true;
            moveu = false;
            pointerId = id;
            startX = clientX;
            startY = clientY;

            const rect = getRect();
            origLeft = rect.left;
            origTop = rect.top;

            pipBox.style.left = rect.left + 'px';
            pipBox.style.top = rect.top + 'px';
            pipBox.style.right = 'auto';
            pipBox.style.bottom = 'auto';
            pipBox.classList.add('dragging');
            pipBox.style.cursor = 'grabbing';
        };

        const moverDrag = (clientX, clientY) => {
            if (!arrastando) return;
            const dx = clientX - startX;
            const dy = clientY - startY;

            if (!moveu && Math.hypot(dx, dy) > 5) {
                moveu = true;
                pipBox.dataset.arrastou = '1';
            }
            if (!moveu) return;

            const rect = getRect();
            const novoLeft = Math.max(8, Math.min(origLeft + dx, window.innerWidth - rect.width - 8));
            const novoTop = Math.max(8, Math.min(origTop + dy, window.innerHeight - rect.height - 8));
            pipBox.style.left = novoLeft + 'px';
            pipBox.style.top = novoTop + 'px';
        };

        const finalizarDrag = () => {
            if (!arrastando) return;
            arrastando = false;
            pipBox.classList.remove('dragging');
            pipBox.style.cursor = '';
            pointerId = null;
            if (moveu) {
                salvarPosicaoPip();
                setTimeout(() => { pipBox.dataset.arrastou = '0'; }, 0);
            }
        };

        pipBox.addEventListener('pointerdown', (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            iniciarDrag(e.clientX, e.clientY, e.pointerId);
            try { pipBox.setPointerCapture(e.pointerId); } catch (_) {}
        });

        pipBox.addEventListener('pointermove', (e) => {
            if (!arrastando || e.pointerId !== pointerId) return;
            moverDrag(e.clientX, e.clientY);
        });

        pipBox.addEventListener('pointerup', (e) => {
            if (e.pointerId !== pointerId) return;
            finalizarDrag();
        });

        pipBox.addEventListener('pointercancel', (e) => {
            if (e.pointerId !== pointerId) return;
            finalizarDrag();
        });

        window.addEventListener('resize', () => {
            if (!pipBox.classList.contains('show')) return;
            const rect = pipBox.getBoundingClientRect();
            if (rect.right > window.innerWidth) {
                pipBox.style.left = (window.innerWidth - rect.width - 8) + 'px';
            }
            if (rect.bottom > window.innerHeight) {
                pipBox.style.top = (window.innerHeight - rect.height - 8) + 'px';
            }
        });
    }

    function salvarPosicaoPip() {
        try {
            const rect = pipBox.getBoundingClientRect();
            localStorage.setItem('pip-posicao', JSON.stringify({
                left: rect.left,
                top: rect.top
            }));
        } catch (_) {}
    }

    function restaurarPosicaoPip() {
        try {
            const salvo = localStorage.getItem('pip-posicao');
            if (!salvo) return;
            const { left, top } = JSON.parse(salvo);
            if (typeof left !== 'number' || typeof top !== 'number') return;
            requestAnimationFrame(() => {
                const rect = pipBox.getBoundingClientRect();
                const w = rect.width || 220;
                const h = rect.height || 150;
                const safeLeft = Math.max(8, Math.min(left, window.innerWidth - w - 8));
                const safeTop = Math.max(8, Math.min(top, window.innerHeight - h - 8));
                pipBox.style.left = safeLeft + 'px';
                pipBox.style.top = safeTop + 'px';
                pipBox.style.right = 'auto';
                pipBox.style.bottom = 'auto';
            });
        } catch (_) {}
    }

    // ==========================================================
    // INTEGRAÇÃO FIREBASE
    // ==========================================================

    function initFirebase(database, usuario) {
        db = database;
        meuUser = usuario;
        getFs().then(() => {
            escutarConvites();
            reconectarChamadaAposReload();
        }).catch(() => {});
    }

    // ==========================================================
    // LISTA DE USUÁRIOS ONLINE
    // ==========================================================

    function carregarAdversarios() {
        if (!db || !meuUser?.id) return;
        const lista = overlay.querySelector('#video-adversarios-lista');
        lista.innerHTML = 'Carregando...';

        getFs().then((fs) => {
            const { collection, query, onSnapshot } = fs;
            if (window.__unsubVideoAdv) {
                try { window.__unsubVideoAdv(); } catch (_) {}
            }
            const q = query(collection(db, "usuarios_online"));

            window.__unsubVideoAdv = onSnapshot(q, (snap) => {
                const agora = Date.now();
                const TIMEOUT = 35000;
                const listaUsuarios = [];

                snap.forEach((d) => {
                    const u = d.data();
                    if (!u.name) return;
                    if (u.ultimaAtividade && (agora - u.ultimaAtividade > TIMEOUT)) return;
                    if (d.id === meuUser.id) return;
                    listaUsuarios.push({ id: d.id, ...u });
                });

                lista.innerHTML = '';
                if (listaUsuarios.length === 0) {
                    lista.innerHTML = 'Nenhum outro usuário online.';
                    return;
                }

                listaUsuarios.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
                listaUsuarios.forEach((u) => {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'video-adversario-btn';
                    btn.textContent = (u.name || 'Anônimo').charAt(0).toUpperCase() + (u.name || '').slice(1);
                    btn.addEventListener('click', () => iniciarChamada(u));
                    lista.appendChild(btn);
                });
            });
        }).catch(() => {});
    }

    // ==========================================================
    // ABRIR / FECHAR
    // ==========================================================

    function abrir() {
        if (!overlay) criarOverlay();
        if (!pipBox) criarPipBox();

        // Se já está em chamada ativa, apenas expande do PiP
        if (salaAtual && peerConnection) {
            sairModoPip();
            return;
        }

        overlay.classList.add('show');
        document.body.style.overflow = 'hidden';
        modoPip = false;
        if (pipBox) pipBox.classList.remove('show');

        if (!db || !meuUser?.id) {
            statusEl.textContent = 'Faça login para usar a chamada de vídeo';
            return;
        }

        overlay.querySelector('#video-adversarios').style.display = 'block';
        statusEl.textContent = 'Escolha um usuário para ligar';
        carregarAdversarios();

        btnEncerrar.style.display = 'none';
        btnAtender.style.display = 'none';
        btnRecusar.style.display = 'none';
        btnMutar.style.display = 'none';
        btnCamera.style.display = 'none';
        videoLocal.style.display = 'none';
    }

    function fechar() {
        if (!overlay) return;
        encerrarChamada(false);

        if (window.__unsubVideoAdv) {
            try { window.__unsubVideoAdv(); } catch (_) {}
            window.__unsubVideoAdv = null;
        }

        overlay.classList.remove('show');
        document.body.style.overflow = '';
        modoPip = false;
        if (pipBox) pipBox.classList.remove('show');
    }

    // ==========================================================
    // PICTURE-IN-PICTURE
    // ==========================================================

    function entrarModoPip() {
        if (!salaAtual) {
            statusEl.textContent = 'Inicie uma chamada para usar o modo PiP';
            return;
        }

        modoPip = true;

        if (pipVideo) pipVideo.srcObject = remoteStream || videoRemoto.srcObject || null;
        if (pipVideoLocal) pipVideoLocal.srcObject = localStream || videoLocal.srcObject || null;
        if (videoRemoto) videoRemoto.srcObject = null;
        if (videoLocal) videoLocal.srcObject = null;

        overlay.classList.remove('show');
        document.body.style.overflow = '';
        pipBox.classList.add('show');
        salvarEstadoVideo();
    }

    function sairModoPip() {
        modoPip = false;

        if (videoRemoto) videoRemoto.srcObject = remoteStream || pipVideo?.srcObject || null;
        if (videoLocal) {
            videoLocal.srcObject = localStream || pipVideoLocal?.srcObject || null;
            if (localStream) videoLocal.style.display = 'block';
        }
        if (pipVideo) pipVideo.srcObject = null;
        if (pipVideoLocal) pipVideoLocal.srcObject = null;

        if (pipBox) pipBox.classList.remove('show');
        overlay.classList.add('show');
        document.body.style.overflow = 'hidden';
        salvarEstadoVideo();
    }

    function atualizarTextoStatus(texto) {
        if (statusEl) statusEl.textContent = texto;
        if (pipStatus) pipStatus.textContent = texto;
    }

    // ==========================================================
    // WEBRTC
    // ==========================================================

    let filaCandidatosRemotos = [];

    function criarPeerConnection() {
        if (peerConnection) {
            try { peerConnection.close(); } catch (_) {}
        }
        candidatosProcessados.clear();
        filaCandidatosRemotos = [];
        peerConnection = new RTCPeerConnection(ICE_SERVERS);

        if (localStream) {
            localStream.getTracks().forEach((track) => {
                peerConnection.addTrack(track, localStream);
            });
        }

        peerConnection.ontrack = (event) => {
            remoteStream = event.streams[0];
            if (modoPip) {
                if (pipVideo) {
                    pipVideo.srcObject = remoteStream;
                    pipVideo.play().catch(() => {});
                }
            } else {
                videoRemoto.srcObject = remoteStream;
                videoRemoto.style.display = 'block';
                videoRemoto.play().catch(() => {});
            }
            atualizarTextoStatus('Chamada ativa');
        };

        peerConnection.onicecandidate = (event) => {
            if (event.candidate && salaAtual) {
                const candJson = event.candidate.toJSON();
                candJson._from = meuUser?.id || '';
                getFs().then((fs) => {
                    fs.updateDoc(fs.doc(db, "chamadas", salaAtual), {
                        candidates: fs.arrayUnion(candJson)
                    }).catch(() => {});
                });
            }
        };
    }

    function processarCandidatosRemotos(candidates) {
        if (!Array.isArray(candidates) || !peerConnection) return;

        // Se remoteDescription ainda não foi definido, guarda na fila para aplicar logo depois
        if (!peerConnection.remoteDescription) {
            filaCandidatosRemotos = candidates;
            return;
        }

        const todos = [...filaCandidatosRemotos, ...candidates];
        filaCandidatosRemotos = [];

        todos.forEach((c) => {
            if (!c || c._from === meuUser?.id) return;
            const chave = `${c.candidate}_${c.sdpMid}_${c.sdpMLineIndex}`;
            if (candidatosProcessados.has(chave)) return;
            candidatosProcessados.add(chave);
            peerConnection.addIceCandidate(new RTCIceCandidate(c))
                .catch(err => console.error('Erro ao adicionar ICE candidate:', err));
        });
    }

    // ==========================================================
    // OUVINTE UNIFICADO DA SALA (SUPORTA RENEGOCIAÇÃO APÓS F5)
    // ==========================================================
    function escutarSalaChamada(salaId) {
        if (unsubSala) {
            try { unsubSala(); } catch (_) {}
        }

        getFs().then((fs) => {
            const { doc, onSnapshot, updateDoc } = fs;
            unsubSala = onSnapshot(doc(db, "chamadas", salaId), async (snap) => {
                if (!snap.exists()) {
                    if (salaAtual === salaId && !encerrando) {
                        atualizarTextoStatus('Chamada encerrada');
                        encerrarChamada(true);
                    }
                    return;
                }

                const data = snap.data();

                if (data.status === 'recusada' || data.status === 'encerrada') {
                    atualizarTextoStatus('Chamada encerrada');
                    encerrarChamada(true);
                    return;
                }

                // 1. Se o outro lado recarregou a página (F5) e enviou uma nova offer de renegociação
                if (data.renegociacao &&
                    data.renegociacao.por !== meuUser?.id &&
                    data.renegociacao.id !== ultimaRenegociacaoProcessada &&
                    data.renegociacao.offer) {

                    ultimaRenegociacaoProcessada = data.renegociacao.id;
                    atualizarTextoStatus('Reconectando vídeo...');

                    try {
                        criarPeerConnection();
                        await peerConnection.setRemoteDescription(
                            new RTCSessionDescription(data.renegociacao.offer)
                        );
                        const novoAnswer = await peerConnection.createAnswer();
                        await peerConnection.setLocalDescription(novoAnswer);

                        await updateDoc(doc(db, "chamadas", salaId), {
                            answer: { type: novoAnswer.type, sdp: novoAnswer.sdp },
                            answerParaRenegociacao: data.renegociacao.id,
                            status: 'ativa'
                        });

                        processarCandidatosRemotos(data.candidates);
                    } catch (err) {
                        console.error('Erro ao responder renegociação:', err);
                    }
                    return;
                }

                // 2. Recebe answer (inicial ou de renegociação)
                if (data.answer && peerConnection && peerConnection.signalingState === 'have-local-offer') {
                    // ✅ Ignora answer velho se estamos aguardando resposta de uma renegociação específica
                    if (ultimaRenegociacaoProcessada && data.answerParaRenegociacao !== ultimaRenegociacaoProcessada) {
                        return;
                    }
                    const answerKey = `${data.answer.sdp?.slice(0, 40)}_${data.answerParaRenegociacao || 'init'}`;
                    if (ultimoAnswerProcessado !== answerKey) {
                        ultimoAnswerProcessado = answerKey;
                        try {
                            await peerConnection.setRemoteDescription(
                                new RTCSessionDescription(data.answer)
                            );
                            processarCandidatosRemotos(data.candidates);
                        } catch (err) {
                            console.error('Erro ao definir remote description:', err);
                        }
                    }
                }

                // 3. Processa candidatos ICE remotos
                processarCandidatosRemotos(data.candidates);

                if (data.status === 'ativa') {
                    atualizarTextoStatus('Chamada ativa');
                    btnAtender.style.display = 'none';
                    btnRecusar.style.display = 'none';
                    btnEncerrar.style.display = 'inline-block';
                    btnMutar.style.display = 'inline-block';
                    btnCamera.style.display = 'inline-block';
                }
            });
        });
    }

    // ==========================================================
    // RECONEXÃO AUTOMÁTICA APÓS F5
    // ==========================================================
    async function reconectarChamadaAposReload() {
        const salvo = sessionStorage.getItem("video-chamada-estado");
        if (!salvo || !db || !meuUser?.id) return;

        let st;
        try { st = JSON.parse(salvo); } catch (_) { limparEstadoVideo(); return; }
        if (!st?.salaAtual || !st?.meuPapel) { limparEstadoVideo(); return; }

        try {
            const fs = await getFs();
            const { doc, getDoc, updateDoc } = fs;
            const snap = await getDoc(doc(db, "chamadas", st.salaAtual));

            if (!snap.exists() || ['encerrada', 'recusada'].includes(snap.data().status)) {
                limparEstadoVideo();
                return;
            }

            salaAtual = st.salaAtual;
            meuPapel = st.meuPapel;
            alvoAtual = st.alvoAtual || null;

            // Restaura a UI exatamente no modo em que estava (PiP ou Modal Expandido)
            overlay.querySelector('#video-adversarios').style.display = 'none';
            btnAtender.style.display = 'none';
            btnRecusar.style.display = 'none';
            btnEncerrar.style.display = 'inline-block';
            btnMutar.style.display = 'inline-block';
            btnCamera.style.display = 'inline-block';

            if (st.exibicao === 'pip') {
                entrarModoPip();
            } else {
                modoPip = false;
                overlay.classList.add('show');
                document.body.style.overflow = 'hidden';
            }

            atualizarTextoStatus('Reconectando vídeo...');

            // ✅ 1. Aguarda 300ms para o navegador liberar a câmera da página anterior
            await new Promise((r) => setTimeout(r, 300));

            // ✅ 2. Religa câmera e microfone e força o play() no vídeo local
            localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
            if (modoPip) {
                if (pipVideoLocal) {
                    pipVideoLocal.srcObject = localStream;
                    pipVideoLocal.play().catch(() => {});
                }
            } else {
                videoLocal.srcObject = localStream;
                videoLocal.style.display = 'block';
                videoLocal.play().catch(() => {});
            }

            // ✅ 3. Cria PeerConnection e ativa o ouvinte ANTES de enviar a oferta de renegociação
            criarPeerConnection();
            salvarEstadoVideo();
            escutarSalaChamada(salaAtual);

            const novaOffer = await peerConnection.createOffer();
            await peerConnection.setLocalDescription(novaOffer);

            const renegId = 'reneg_' + meuUser.id + '_' + Date.now();
            ultimaRenegociacaoProcessada = renegId;

            await updateDoc(doc(db, "chamadas", salaAtual), {
                renegociacao: {
                    id: renegId,
                    por: meuUser.id,
                    offer: { type: novaOffer.type, sdp: novaOffer.sdp },
                    em: Date.now()
                },
                answer: null,
                candidates: [],
                status: 'ativa'
            });

        } catch (err) {
            console.error('Erro ao reconectar chamada após F5:', err);
            atualizarTextoStatus('Falha ao reconectar câmera/microfone.');
        }
    }

     // ==========================================================
    // INICIAR CHAMADA
    // ==========================================================
    async function iniciarChamada(alvo) {
        if (!db || !meuUser?.id) return;

        alvoAtual = alvo;
        meuPapel = 'caller';
        salaAtual = 'chamada_' + meuUser.id + '_' + Date.now();
        ultimaRenegociacaoProcessada = null;
        ultimoAnswerProcessado = null;

        overlay.querySelector('#video-adversarios').style.display = 'none';
        atualizarTextoStatus(`Ligando para ${alvo.name}...`);
        btnEncerrar.style.display = 'inline-block';

        try {
            localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
            videoLocal.srcObject = localStream;
            videoLocal.style.display = 'block';
            videoLocal.play().catch(() => {});
        } catch (e) {
            console.error('Erro getUserMedia (iniciar):', e);
            if (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError') {
                atualizarTextoStatus('Permissão negada. Libere câmera/microfone nas configurações do navegador.');
            } else if (e.name === 'NotFoundError' || e.name === 'DevicesNotFoundError') {
                atualizarTextoStatus('Nenhuma câmera/microfone encontrado.');
            } else {
                atualizarTextoStatus('Erro ao acessar câmera/microfone.');
            }
            salaAtual = null;
            meuPapel = null;
            alvoAtual = null;
            overlay.querySelector('#video-adversarios').style.display = 'block';
            btnEncerrar.style.display = 'none';
            return;
        }

        criarPeerConnection();
        const offer = await peerConnection.createOffer();
        await peerConnection.setLocalDescription(offer);

        const fs = await getFs();
        const { doc, setDoc } = fs;

        await setDoc(doc(db, "chamadas", salaAtual), {
            callerId: meuUser.id,
            callerNome: meuUser.name,
            calleeId: alvo.id,
            calleeNome: alvo.name,
            offer: { type: offer.type, sdp: offer.sdp },
            answer: null,
            renegociacao: null,
            answerParaRenegociacao: null,
            candidates: [],
            status: 'chamando',
            criadaEm: Date.now()
        });

        salvarEstadoVideo();
        escutarSalaChamada(salaAtual);
    }

    // ==========================================================
    // RECEBER CHAMADA
    // ==========================================================

    function escutarConvites() {
        if (!db || !meuUser?.id) return;

        getFs().then((fs) => {
            const { collection, query, where, onSnapshot, deleteDoc } = fs;
            if (unsubConvites) unsubConvites();

            const q = query(
                collection(db, "chamadas"),
                where("calleeId", "==", meuUser.id),
                where("status", "==", "chamando")
            );

            unsubConvites = onSnapshot(q, (snap) => {
                const agora = Date.now();
                const LIMITE_MS = 60 * 1000;

                snap.docChanges().forEach((change) => {
                    if (change.type === 'added') {
                        if (salaAtual || encerrando) return;

                        const chamada = { id: change.doc.id, ...change.doc.data() };

                        if (chamada.criadaEm && (agora - chamada.criadaEm) > LIMITE_MS) {
                            deleteDoc(change.doc.ref).catch(() => {});
                            return;
                        }

                        if (!overlay.classList.contains('show')) {
                            abrir();
                        }

                        alvoAtual = { id: chamada.callerId, name: chamada.callerNome };
                        salaAtual = chamada.id;
                        meuPapel = 'callee';

                        atualizarTextoStatus(`${chamada.callerNome} está ligando...`);
                        btnAtender.style.display = 'inline-block';
                        btnRecusar.style.display = 'inline-block';
                        btnEncerrar.style.display = 'none';
                        btnMutar.style.display = 'none';
                        btnCamera.style.display = 'none';
                    }
                });
            });
        });
    }

    // ==========================================================
    // ATENDER CHAMADA
    // ==========================================================

    async function atenderChamada() {
        if (!salaAtual) return;

        meuPapel = 'callee';
        ultimaRenegociacaoProcessada = null;
        ultimoAnswerProcessado = null;

        try {
            localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
            videoLocal.srcObject = localStream;
            videoLocal.style.display = 'block';
        } catch (e) {
            console.error('Erro getUserMedia (atender):', e);
            if (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError') {
                atualizarTextoStatus('Permissão negada. Libere câmera/microfone nas configurações do navegador.');
            } else if (e.name === 'NotFoundError' || e.name === 'DevicesNotFoundError') {
                atualizarTextoStatus('Nenhuma câmera/microfone encontrado.');
            } else {
                atualizarTextoStatus('Erro ao acessar câmera/microfone.');
            }
            salaAtual = null;
            meuPapel = null;
            alvoAtual = null;
            btnAtender.style.display = 'none';
            btnRecusar.style.display = 'none';
            overlay.querySelector('#video-adversarios').style.display = 'block';
            return;
        }

        criarPeerConnection();

        const fs = await getFs();
        const { doc, getDoc, updateDoc } = fs;
        const snap = await getDoc(doc(db, "chamadas", salaAtual));
        if (!snap.exists()) return;

        const data = snap.data();
        await peerConnection.setRemoteDescription(new RTCSessionDescription(data.offer));

        const answer = await peerConnection.createAnswer();
        await peerConnection.setLocalDescription(answer);

        await updateDoc(doc(db, "chamadas", salaAtual), {
            answer: { type: answer.type, sdp: answer.sdp },
            status: 'ativa'
        });

        btnAtender.style.display = 'none';
        btnRecusar.style.display = 'none';
        btnEncerrar.style.display = 'inline-block';
        btnMutar.style.display = 'inline-block';
        btnCamera.style.display = 'inline-block';
        atualizarTextoStatus('Chamada ativa');

        salvarEstadoVideo();
        escutarSalaChamada(salaAtual);
    }

    // ==========================================================
    // RECUSAR CHAMADA
    // ==========================================================

    function recusarChamada() {
        if (!salaAtual) return;
        getFs().then((fs) => {
            fs.updateDoc(fs.doc(db, "chamadas", salaAtual), { status: 'recusada' }).catch(() => {});
        });
        encerrarChamada(true);
    }

    // ==========================================================
    // ENCERRAR CHAMADA
    // ==========================================================

    function encerrarChamada(remoto = false) {
        if (encerrando) return;
        encerrando = true;
        limparEstadoVideo();

        if (peerConnection) {
            peerConnection.close();
            peerConnection = null;
        }

        if (localStream) {
            localStream.getTracks().forEach((t) => t.stop());
            localStream = null;
        }

        remoteStream = null;

        if (videoLocal) {
            videoLocal.srcObject = null;
            videoLocal.style.display = 'none';
        }
        if (videoRemoto) {
            videoRemoto.srcObject = null;
        }
        if (pipVideo) pipVideo.srcObject = null;
        if (pipVideoLocal) pipVideoLocal.srcObject = null;

        if (unsubSala) {
            try { unsubSala(); } catch (_) {}
            unsubSala = null;
        }

        if (!remoto && salaAtual && db) {
            getFs().then((fs) => {
                fs.updateDoc(fs.doc(db, "chamadas", salaAtual), { status: 'encerrada' }).catch(() => {});
            });
        }

        if (salaAtual && db) {
            const salaParaApagar = salaAtual;
            getFs().then((fs) => {
                setTimeout(() => {
                    fs.deleteDoc(fs.doc(db, "chamadas", salaParaApagar)).catch(() => {});
                }, 500);
            });
        }

        salaAtual = null;
        meuPapel = null;
        alvoAtual = null;
        modoPip = false;
        candidatosProcessados.clear();
        ultimaRenegociacaoProcessada = null;
        ultimoAnswerProcessado = null;

        if (pipBox) pipBox.classList.remove('show');

        if (overlay) {
            overlay.querySelector('#video-adversarios').style.display = 'block';
            btnAtender.style.display = 'none';
            btnRecusar.style.display = 'none';
            btnEncerrar.style.display = 'none';
            btnMutar.style.display = 'none';
            btnCamera.style.display = 'none';
            atualizarTextoStatus(remoto ? 'Chamada encerrada pelo oponente' : 'Escolha um usuário para ligar');
            if (overlay.classList.contains('show')) {
                carregarAdversarios();
            }
        }

        setTimeout(() => { encerrando = false; }, 1000);
    }

    // ==========================================================
    // CONTROLES DE MÍDIA
    // ==========================================================

    function toggleMudo() {
        if (!localStream) return;
        const audioTrack = localStream.getAudioTracks()[0];
        if (audioTrack) {
            audioTrack.enabled = !audioTrack.enabled;
            btnMutar.textContent = audioTrack.enabled ? '🎤 Mudo' : '🎤 Ativar';
            if (pipBadge) {
                pipBadge.textContent = audioTrack.enabled ? '📹' : '🔇';
            }
        }
    }

    function toggleCamera() {
        if (!localStream) return;
        const videoTrack = localStream.getVideoTracks()[0];
        if (videoTrack) {
            videoTrack.enabled = !videoTrack.enabled;
            btnCamera.textContent = videoTrack.enabled ? '📷 Câmera' : '📷 Ativar';
        }
    }

    // ==========================================================
    // API PÚBLICA
    // ==========================================================

    return { init, abrir, fechar, initFirebase };
})();

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => VideoChamada.init());
} else {
    VideoChamada.init();
}

window.VideoChamada = VideoChamada;