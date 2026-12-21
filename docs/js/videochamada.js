// ============================================================
// CHAMADA DE VÍDEO P2P (WebRTC + Firestore signaling)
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
    let encerrando = false; // ✅ evita re-disparo de convites durante encerramento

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
            videoRemoto.style.display = 'block';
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

                // 1. Quando a resposta chegar, define a descrição remota
                if (data.answer && peerConnection && !peerConnection.currentRemoteDescription) {
                    peerConnection.setRemoteDescription(new RTCSessionDescription(data.answer))
                        .catch(err => console.error('Erro ao definir remote description:', err));
                }

                // 2. Adiciona candidatos ICE
                if (data.candidates && data.candidates.length && peerConnection) {
                    data.candidates.forEach((c) => {
                        if (c && !c._added) {
                            peerConnection.addIceCandidate(new RTCIceCandidate(c))
                                .catch(err => console.error('Erro ao adicionar ICE candidate:', err));
                            c._added = true;
                        }
                    });
                }

                // ✅ 3. CORREÇÃO: Atualiza a interface quando a chamada for aceita
                if (data.status === 'ativa') {
                    statusEl.textContent = 'Chamada ativa';
                    btnEncerrar.style.display = 'inline-block';
                    btnMutar.style.display = 'inline-block';
                    btnCamera.style.display = 'inline-block';
                }

                // 4. Se a chamada foi recusada ou encerrada
                if (data.status === 'recusada' || data.status === 'encerrada') {
                    statusEl.textContent = 'Chamada encerrada';
                    encerrarChamada(true); // ✅ true = não propagar de novo
                }
            });
        });
    }

    // ---------- RECEBER CHAMADA (com filtro de tempo) ----------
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
                        // ✅ Ignora se já estiver em chamada ou encerrando
                        if (salaAtual || encerrando) return;

                        const chamada = { id: change.doc.id, ...change.doc.data() };

                        // ✅ Ignora chamadas antigas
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
                        encerrarChamada(true); // ✅ não propaga de novo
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
        if (encerrando) return; // evita reentrância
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
        if (unsubSala) { try { unsubSala(); } catch (_) {} unsubSala = null; }

        // ✅ Propaga encerramento apenas se não foi remoto
        if (!remoto && salaAtual && db) {
            import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
                fs.updateDoc(fs.doc(db, "chamadas", salaAtual), { status: 'encerrada' }).catch(() => {});
            });
        }

        // ✅ Apaga o documento para não re-disparar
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

        // ✅ Libera flag após um tempo
        setTimeout(() => { encerrando = false; }, 1000);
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

    // ---------- API PÚBLICA ----------
    return { init, abrir, fechar, initFirebase };
})();

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => VideoChamada.init());
} else {
    VideoChamada.init();
}

window.VideoChamada = VideoChamada;