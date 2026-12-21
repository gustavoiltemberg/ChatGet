// ============================================================
// CHAMADA DE VÍDEO P2P (WebRTC + Firestore signaling)
// + MODO PICTURE-IN-PICTURE (estilo Google Meet)
// ============================================================
// Coleção Firestore:
//   chamadas/{salaId}
//     callerId, callerNome, calleeId, calleeNome
//     offer, answer, candidates[], status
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
    let encerrando = false;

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
                        <button type="button" class="video-minimize" id="video-minimize" title="Minimizar (Picture-in-Picture)" aria-label="Minimizar chamada">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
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

        // ✅ Clique fora: minimiza se chamada ativa; senão fecha
        overlay.addEventListener('click', (e) => {
            if (e.target !== overlay) return;
            e.stopPropagation(); // ✅ impede borbulhamento
            if (peerConnection && salaAtual) {
                entrarModoPip();
            } else {
                fechar();
            }
        });

        btnAtender.addEventListener('click', atenderChamada);
        btnRecusar.addEventListener('click', recusarChamada);
        btnEncerrar.addEventListener('click', encerrarChamada);
        btnMutar.addEventListener('click', toggleMudo);
        btnCamera.addEventListener('click', toggleCamera);

        // Duplo clique no vídeo remoto também entra em PiP
        videoRemoto.addEventListener('dblclick', () => {
            if (peerConnection && !modoPip) entrarModoPip();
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
        pipBox.title = 'Clique para voltar à chamada';
        pipBox.innerHTML = `
            <div class="video-pip-videos">
                <video class="video-pip-remoto" id="video-pip-remoto" autoplay playsinline></video>
                <video class="video-pip-local" id="video-pip-local" autoplay playsinline muted></video>
            </div>
            <div class="video-pip-overlay">
                <span class="video-pip-badge" id="video-pip-badge">📹</span>
                <span class="video-pip-status" id="video-pip-status">Chamada ativa</span>
                <button type="button" class="video-pip-encerrar" id="video-pip-encerrar" title="Encerrar chamada" aria-label="Encerrar chamada">📴</button>
            </div>
        `;
        document.body.appendChild(pipBox);

        pipVideo = pipBox.querySelector('#video-pip-remoto');
        pipVideoLocal = pipBox.querySelector('#video-pip-local');
        pipStatus = pipBox.querySelector('#video-pip-status');
        pipBadge = pipBox.querySelector('#video-pip-badge');

        // Clique no PiP volta ao modal normal (exceto no botão de encerrar)
        pipBox.addEventListener('click', (e) => {
            if (e.target.closest('.video-pip-encerrar')) return;
            sairModoPip();
        });

        // Botão de encerrar dentro do PiP
        pipBox.querySelector('#video-pip-encerrar').addEventListener('click', (e) => {
            e.stopPropagation();
            encerrarChamada();
        });
    }

    // ---------- INTEGRAÇÃO FIREBASE ----------
    function initFirebase(database, usuario) {
        db = database;
        meuUser = usuario;
        escutarConvites();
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
        if (!pipBox) criarPipBox();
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
        encerrarChamada();
        if (window.__unsubVideoAdv) { try { window.__unsubVideoAdv(); } catch (_) {} window.__unsubVideoAdv = null; }
        overlay.classList.remove('show');
        document.body.style.overflow = '';
        modoPip = false;
        if (pipBox) pipBox.classList.remove('show');
    }

    // ---------- PICTURE-IN-PICTURE ----------
    function entrarModoPip() {
        if (!peerConnection || !salaAtual) {
            statusEl.textContent = 'Inicie uma chamada para usar o modo PiP';
            return;
        }
        if (modoPip) return;

        modoPip = true;

        // Transfere os streams para os vídeos do PiP
        if (pipVideo) pipVideo.srcObject = remoteStream || videoRemoto.srcObject || null;
        if (pipVideoLocal) pipVideoLocal.srcObject = localStream || videoLocal.srcObject || null;

        // ✅ Limpa os srcObject do modal (SEM parar os tracks!)
        // Evita que o navegador libere a câmera quando o modal fica display:none
        if (videoRemoto) videoRemoto.srcObject = null;
        if (videoLocal) videoLocal.srcObject = null;

        // Esconde o modal e mostra o PiP
        overlay.classList.remove('show');
        document.body.style.overflow = '';
        pipBox.classList.add('show');
    }

    function sairModoPip() {
        if (!modoPip) return;
        modoPip = false;

        // Transfere os streams de volta para o modal
        if (videoRemoto) videoRemoto.srcObject = pipVideo.srcObject || null;
        if (videoLocal) videoLocal.srcObject = pipVideoLocal.srcObject || null;

        // Limpa o PiP
        if (pipVideo) pipVideo.srcObject = null;
        if (pipVideoLocal) pipVideoLocal.srcObject = null;

        pipBox.classList.remove('show');
        overlay.classList.add('show');
        document.body.style.overflow = 'hidden';
    }

    // ---------- WEBRTC ----------
    function criarPeerConnection() {
        peerConnection = new RTCPeerConnection(ICE_SERVERS);

        localStream.getTracks().forEach((track) => {
            peerConnection.addTrack(track, localStream);
        });

        peerConnection.ontrack = (event) => {
            remoteStream = event.streams[0];
            if (modoPip) {
                if (pipVideo) pipVideo.srcObject = remoteStream;
            } else {
                videoRemoto.srcObject = remoteStream;
                videoRemoto.style.display = 'block';
            }
        };

        peerConnection.onicecandidate = (event) => {
            if (event.candidate) {
                import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
                    fs.updateDoc(fs.doc(db, "chamadas", salaAtual), {
                        candidates: fs.arrayUnion(event.candidate.toJSON())
                    }).catch(() => {});
                });
            }
        };
    }

    async function iniciarChamada(alvo) {
        if (!db || !meuUser?.id) return;
        alvoAtual = alvo;
        salaAtual = 'chamada_' + meuUser.id + '_' + Date.now();
        overlay.querySelector('#video-adversarios').style.display = 'none';
        statusEl.textContent = `Ligando para ${alvo.name}...`;
        btnEncerrar.style.display = 'inline-block';

        try {
            localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
            videoLocal.srcObject = localStream;
            videoLocal.style.display = 'block';
        } catch (e) {
            console.error('Erro getUserMedia (iniciar):', e);
            if (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError') {
                statusEl.textContent = 'Permissão negada. Libere câmera/microfone nas configurações do navegador.';
            } else if (e.name === 'NotFoundError' || e.name === 'DevicesNotFoundError') {
                statusEl.textContent = 'Nenhuma câmera/microfone encontrado.';
            } else {
                statusEl.textContent = 'Erro ao acessar câmera/microfone.';
            }
            salaAtual = null;
            alvoAtual = null;
            overlay.querySelector('#video-adversarios').style.display = 'block';
            btnEncerrar.style.display = 'none';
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

                if (data.answer && peerConnection && !peerConnection.currentRemoteDescription) {
                    peerConnection.setRemoteDescription(new RTCSessionDescription(data.answer))
                        .catch(err => console.error('Erro ao definir remote description:', err));
                }

                if (data.candidates && data.candidates.length && peerConnection) {
                    data.candidates.forEach((c) => {
                        if (c && !c._added) {
                            peerConnection.addIceCandidate(new RTCIceCandidate(c))
                                .catch(err => console.error('Erro ao adicionar ICE candidate:', err));
                            c._added = true;
                        }
                    });
                }

                if (data.status === 'ativa') {
                    statusEl.textContent = 'Chamada ativa';
                    btnEncerrar.style.display = 'inline-block';
                    btnMutar.style.display = 'inline-block';
                    btnCamera.style.display = 'inline-block';
                }

                if (data.status === 'recusada' || data.status === 'encerrada') {
                    statusEl.textContent = 'Chamada encerrada';
                    encerrarChamada(true);
                }
            });
        });
    }

    // ---------- RECEBER CHAMADA ----------
    function escutarConvites() {
        if (!db || !meuUser?.id) return;
        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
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
                        statusEl.textContent = `${chamada.callerNome} está ligando...`;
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

    // ---------- ATENDER CHAMADA ----------
    async function atenderChamada() {
        if (!salaAtual) return;

        try {
            localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
            videoLocal.srcObject = localStream;
            videoLocal.style.display = 'block';
        } catch (e) {
            console.error('Erro getUserMedia (atender):', e);
            if (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError') {
                statusEl.textContent = 'Permissão negada. Libere câmera/microfone nas configurações do navegador.';
            } else if (e.name === 'NotFoundError' || e.name === 'DevicesNotFoundError') {
                statusEl.textContent = 'Nenhuma câmera/microfone encontrado.';
            } else {
                statusEl.textContent = 'Erro ao acessar câmera/microfone.';
            }
            salaAtual = null;
            alvoAtual = null;
            btnAtender.style.display = 'none';
            btnRecusar.style.display = 'none';
            overlay.querySelector('#video-adversarios').style.display = 'block';
            return;
        }

        criarPeerConnection();

        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            const { doc, getDoc, updateDoc, onSnapshot } = fs;
            getDoc(doc(db, "chamadas", salaAtual)).then(async (snap) => {
                if (!snap.exists()) return;
                const data = snap.data();
                await peerConnection.setRemoteDescription(new RTCSessionDescription(data.offer));
                const answer = await peerConnection.createAnswer();
                await peerConnection.setLocalDescription(answer);

                updateDoc(doc(db, "chamadas", salaAtual), {
                    answer: { type: answer.type, sdp: answer.sdp },
                    status: 'ativa'
                });

                unsubSala = onSnapshot(doc(db, "chamadas", salaAtual), (snap2) => {
                    if (!snap2.exists()) return;
                    const d = snap2.data();
                    if (d.candidates) {
                        d.candidates.forEach((c) => {
                            if (c && !c._added && peerConnection) {
                                peerConnection.addIceCandidate(new RTCIceCandidate(c))
                                    .catch(err => console.error('Erro ICE (atender):', err));
                                c._added = true;
                            }
                        });
                    }
                    if (d.status === 'encerrada' || d.status === 'recusada') {
                        encerrarChamada(true);
                    }
                });

                btnAtender.style.display = 'none';
                btnRecusar.style.display = 'none';
                btnEncerrar.style.display = 'inline-block';
                btnMutar.style.display = 'inline-block';
                btnCamera.style.display = 'inline-block';
                statusEl.textContent = 'Chamada ativa';
            });
        });
    }

    function recusarChamada() {
        if (!salaAtual) return;
        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            fs.updateDoc(fs.doc(db, "chamadas", salaAtual), { status: 'recusada' }).catch(() => {});
        });
        encerrarChamada(true);
    }

    // ---------- ENCERRAR CHAMADA ----------
    function encerrarChamada(remoto = false) {
        if (encerrando) return;
        encerrando = true;

        if (peerConnection) {
            peerConnection.close();
            peerConnection = null;
        }
        if (localStream) {
            localStream.getTracks().forEach((t) => t.stop());
            localStream = null;
        }
        if (videoLocal) {
            videoLocal.srcObject = null;
            videoLocal.style.display = 'none';
        }
        if (videoRemoto) {
            videoRemoto.srcObject = null;
        }
        if (pipVideo) pipVideo.srcObject = null;
        if (pipVideoLocal) pipVideoLocal.srcObject = null;
        if (unsubSala) { try { unsubSala(); } catch (_) {} unsubSala = null; }

        if (!remoto && salaAtual && db) {
            import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
                fs.updateDoc(fs.doc(db, "chamadas", salaAtual), { status: 'encerrada' }).catch(() => {});
            });
        }

        if (salaAtual && db) {
            const salaParaApagar = salaAtual;
            import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
                setTimeout(() => {
                    fs.deleteDoc(fs.doc(db, "chamadas", salaParaApagar)).catch(() => {});
                }, 500);
            });
        }

        salaAtual = null;
        alvoAtual = null;
        modoPip = false;

        if (pipBox) pipBox.classList.remove('show');

        if (overlay) {
            overlay.querySelector('#video-adversarios').style.display = 'block';
            btnAtender.style.display = 'none';
            btnRecusar.style.display = 'none';
            btnEncerrar.style.display = 'none';
            btnMutar.style.display = 'none';
            btnCamera.style.display = 'none';
            statusEl.textContent = remoto ? 'Chamada encerrada pelo oponente' : 'Escolha um usuário para ligar';
            if (overlay.classList.contains('show')) {
                carregarAdversarios();
            }
        }

        setTimeout(() => { encerrando = false; }, 1000);
    }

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

    // ---------- API PÚBLICA ----------
    return { init, abrir, fechar, initFirebase };
})();

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => VideoChamada.init());
} else {
    VideoChamada.init();
}

window.VideoChamada = VideoChamada;