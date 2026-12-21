// ============================================================
// CHAMADA DE VÍDEO P2P (WebRTC + Firestore signaling)
// ============================================================
// Estados:
//   "ocioso"    -> escolhendo adversário
//   "chamando"  -> eu liguei, aguardando atender
//   "recebendo" -> alguém está me ligando
//   "ativa"     -> chamada em andamento
// ============================================================

const VideoChamada = (() => {
    let db = null;
    let meuUser = null;
    let peerConnection = null;
    let localStream = null;
    let remoteStream = null;
    let salaAtual = null;
    let unsubSala = null;
    let unsubConvites = null;
    let alvoAtual = null;
    let estado = 'ocioso'; // ocioso | chamando | recebendo | ativa

    let overlay = null;
    let videoRemoto = null;
    let videoLocal = null;
    let statusEl = null;
    let btnAtender = null;
    let btnRecusar = null;
    let btnEncerrar = null;
    let btnMutar = null;
    let btnCamera = null;

    const ICE_SERVERS = {
        iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' }
        ]
    };

    // ---------- INICIALIZAÇÃO ----------
    function init() {
        injetarBotao();
        criarOverlay();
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
                    <button type="button" class="video-close" id="video-close" aria-label="Fechar">&times;</button>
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
        overlay.addEventListener('click', (e) => { if (e.target === overlay) fechar(); });

        btnAtender.addEventListener('click', atenderChamada);
        btnRecusar.addEventListener('click', recusarChamada);
        btnEncerrar.addEventListener('click', encerrarChamada);
        btnMutar.addEventListener('click', toggleMudo);
        btnCamera.addEventListener('click', toggleCamera);
    }

    // ---------- INTEGRAÇÃO FIREBASE ----------
    function initFirebase(database, usuario) {
        db = database;
        meuUser = usuario;
        escutarConvites();
    }

    // ---------- CONTROLE DE UI POR ESTADO ----------
    function atualizarUI() {
        if (!overlay) return;

        const mostrarAdversarios = (estado === 'ocioso');
        const mostrarAtenderRecusar = (estado === 'recebendo');
        const mostrarControlesAtiva = (estado === 'ativa');
        const mostrarEncerrar = (estado === 'chamando' || estado === 'ativa');

        overlay.querySelector('#video-adversarios').style.display =
            mostrarAdversarios ? 'block' : 'none';

        btnAtender.style.display = mostrarAtenderRecusar ? 'inline-block' : 'none';
        btnRecusar.style.display = mostrarAtenderRecusar ? 'inline-block' : 'none';
        btnEncerrar.style.display = mostrarEncerrar ? 'inline-block' : 'none';
        btnMutar.style.display = mostrarControlesAtiva ? 'inline-block' : 'none';
        btnCamera.style.display = mostrarControlesAtiva ? 'inline-block' : 'none';

        // Esconde os balões se não houver vídeo ativo
        videoRemoto.style.display = (estado === 'ativa') ? 'block' : 'none';
        videoLocal.style.display = (estado === 'ativa' || estado === 'chamando') ? 'block' : 'none';
    }

    // ---------- LISTA DE USUÁRIOS ONLINE ----------
    function carregarAdversarios() {
        if (!db || !meuUser?.id) return;
        const lista = overlay.querySelector('#video-adversarios-lista');
        lista.innerHTML = '<div class="video-adversarios-vazio">Carregando...</div>';

        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            const { collection, query, onSnapshot } = fs;
            if (window.__unsubVideoAdv) { try { window.__unsubVideoAdv(); } catch (_) {} }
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
                    lista.innerHTML = '<div class="video-adversarios-vazio">Nenhum outro usuário online.</div>';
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

    // ---------- ABRIR / FECHAR ----------
    function abrir() {
        if (!overlay) criarOverlay();
        overlay.classList.add('show');
        document.body.style.overflow = 'hidden';
        if (!db || !meuUser?.id) {
            statusEl.textContent = 'Faça login para usar a chamada de vídeo';
            return;
        }
        if (estado === 'ocioso') {
            statusEl.textContent = 'Escolha um usuário para ligar';
            carregarAdversarios();
        }
        atualizarUI();
    }

    function fechar() {
        if (!overlay) return;
        encerrarChamada();
        if (window.__unsubVideoAdv) { try { window.__unsubVideoAdv(); } catch (_) {} window.__unsubVideoAdv = null; }
        overlay.classList.remove('show');
        document.body.style.overflow = '';
    }

    // ---------- WEBRTC ----------
    function criarPeerConnection() {
        peerConnection = new RTCPeerConnection(ICE_SERVERS);

        localStream.getTracks().forEach((track) => {
            peerConnection.addTrack(track, localStream);
        });

        peerConnection.ontrack = (event) => {
            remoteStream = event.streams[0];
            videoRemoto.srcObject = remoteStream;
        };

        peerConnection.onicecandidate = (event) => {
            if (event.candidate) {
                import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
                    fs.updateDoc(fs.doc(db, "chamadas", salaAtual), {
                        candidates: fs.arrayUnion(event.candidate.toJSON())
                    });
                });
            }
        };
    }

    async function iniciarChamada(alvo) {
        if (!db || !meuUser?.id) return;
        alvoAtual = alvo;
        salaAtual = 'chamada_' + meuUser.id + '_' + Date.now();
        estado = 'chamando';
        statusEl.textContent = `Ligando para ${alvo.name}...`;
        atualizarUI();

        // ✅ Pede a câmera somente aqui (clique do usuário)
        try {
            localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
            videoLocal.srcObject = localStream;
        } catch (e) {
            statusEl.textContent = 'Permissão de câmera/microfone negada';
            estado = 'ocioso';
            atualizarUI();
            return;
        }

        criarPeerConnection();

        const offer = await peerConnection.createOffer();
        await peerConnection.setLocalDescription(offer);

        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            const { doc, setDoc, onSnapshot } = fs;
            setDoc(doc(db, "chamadas", salaAtual), {
                callerId: meuUser.id,
                callerNome: meuUser.name,
                calleeId: alvo.id,
                calleeNome: alvo.name,
                offer: { type: offer.type, sdp: offer.sdp },
                answer: null,
                candidates: [],
                status: 'chamando',
                criadaEm: Date.now()
            });

            unsubSala = onSnapshot(doc(db, "chamadas", salaAtual), (snap) => {
                if (!snap.exists()) return;
                const data = snap.data();

                if (data.answer && !peerConnection.currentRemoteDescription) {
                    peerConnection.setRemoteDescription(new RTCSessionDescription(data.answer));
                }

                if (data.candidates && data.candidates.length) {
                    data.candidates.forEach((c) => {
                        if (c && !c._added) {
                            peerConnection.addIceCandidate(new RTCIceCandidate(c));
                            c._added = true;
                        }
                    });
                }

                if (data.status === 'recusada' || data.status === 'encerrada') {
                    statusEl.textContent = 'Chamada encerrada';
                    encerrarChamada();
                }

                if (data.status === 'ativa' && estado === 'chamando') {
                    estado = 'ativa';
                    statusEl.textContent = 'Chamada ativa';
                    atualizarUI();
                }
            });
        });
    }

    // ---------- RECEBER CHAMADA ----------
    function escutarConvites() {
        if (!db || !meuUser?.id) return;
        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            const { collection, query, where, onSnapshot } = fs;
            if (unsubConvites) unsubConvites();

            const q = query(
                collection(db, "chamadas"),
                where("calleeId", "==", meuUser.id),
                where("status", "==", "chamando")
            );

            unsubConvites = onSnapshot(q, (snap) => {
                snap.docChanges().forEach((change) => {
                    if (change.type === 'added') {
                        const chamada = { id: change.doc.id, ...change.doc.data() };
                        // ✅ NÃO pede câmera aqui! Apenas mostra o modal
                        if (!overlay) criarOverlay();
                        overlay.classList.add('show');
                        document.body.style.overflow = 'hidden';
                        alvoAtual = { id: chamada.callerId, name: chamada.callerNome };
                        salaAtual = chamada.id;
                        estado = 'recebendo';
                        statusEl.textContent = `${chamada.callerNome} está ligando...`;
                        atualizarUI();
                    }
                });
            });
        });
    }

    // ---------- ATENDER CHAMADA ----------
    async function atenderChamada() {
        if (!salaAtual) return;

        // ✅ Só aqui (clique do usuário) pedimos a câmera
        try {
            localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
            videoLocal.srcObject = localStream;
        } catch (e) {
            statusEl.textContent = 'Permissão de câmera/microfone negada';
            return;
        }

        criarPeerConnection();

        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            const { doc, getDoc, updateDoc, onSnapshot } = fs;
            getDoc(doc(db, "chamadas", salaAtual)).then(async (snap) => {
                const data = snap.data();
                await peerConnection.setRemoteDescription(new RTCSessionDescription(data.offer));
                const answer = await peerConnection.createAnswer();
                await peerConnection.setLocalDescription(answer);

                updateDoc(doc(db, "chamadas", salaAtual), {
                    answer: { type: answer.type, sdp: answer.sdp },
                    status: 'ativa'
                });

                unsubSala = onSnapshot(doc(db, "chamadas", salaAtual), (snap2) => {
                    const d = snap2.data();
                    if (d.candidates) {
                        d.candidates.forEach((c) => {
                            if (c && !c._added) {
                                peerConnection.addIceCandidate(new RTCIceCandidate(c));
                                c._added = true;
                            }
                        });
                    }
                    if (d.status === 'encerrada') encerrarChamada();
                });

                estado = 'ativa';
                statusEl.textContent = 'Chamada ativa';
                atualizarUI();
            });
        });
    }

    function recusarChamada() {
        if (salaAtual && db) {
            import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
                fs.updateDoc(fs.doc(db, "chamadas", salaAtual), { status: 'recusada' }).catch(() => {});
            });
        }
        encerrarChamada();
    }

    function encerrarChamada() {
        if (peerConnection) { peerConnection.close(); peerConnection = null; }
        if (localStream) { localStream.getTracks().forEach((t) => t.stop()); localStream = null; }
        if (videoLocal) videoLocal.srcObject = null;
        if (videoRemoto) videoRemoto.srcObject = null;
        if (unsubSala) { try { unsubSala(); } catch (_) {} unsubSala = null; }

        if (salaAtual && db) {
            import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
                fs.updateDoc(fs.doc(db, "chamadas", salaAtual), { status: 'encerrada' }).catch(() => {});
            });
        }

        salaAtual = null;
        alvoAtual = null;
        estado = 'ocioso';

        if (overlay) {
            statusEl.textContent = 'Escolha um usuário para ligar';
            atualizarUI();
            carregarAdversarios();
        }
    }

    function toggleMudo() {
        if (!localStream) return;
        const audioTrack = localStream.getAudioTracks()[0];
        if (audioTrack) {
            audioTrack.enabled = !audioTrack.enabled;
            btnMutar.textContent = audioTrack.enabled ? '🎤 Mudo' : '🎤 Ativar';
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

    return { init, abrir, fechar, initFirebase };
})();

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => VideoChamada.init());
} else {
    VideoChamada.init();
}

window.VideoChamada = VideoChamada;