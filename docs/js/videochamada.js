// ============================================================
// CHAMADA DE VÍDEO P2P EM GRUPO (WebRTC Mesh + Firestore)
// ============================================================
// Coleção Firestore:
//   chamadas/{salaId}
//     criadorId, criadorNome, status, criadaEm
//     participantes: { [uid]: { nome, entrouEm } }
//   chamadas/{salaId}/sinais/{parId}
//     { de, para, type, sdp }
//   chamadas/{salaId}/candidatos/{parId}
//     { de, para, candidate }
// ============================================================

const VideoChamada = (() => {
    let db = null;
    let meuUser = null;

    // Estado da sala
    let salaAtual = null;
    let unsubSala = null;
    let unsubConvites = null;
    let unsubSinais = null;
    let unsubCandidatos = null;
    let encerrando = false;

    // Streams
    let localStream = null;

    // Conexões por participante remoto
    // Map<uid, { pc, stream, videoEl, wrapper, nome, criouOffer }>
    const peers = new Map();

    // Elementos de UI
    let overlay = null;
    let palco = null;
    let statusEl = null;
    let btnAtender = null;
    let btnRecusar = null;
    let btnEncerrar = null;
    let btnMutar = null;
    let btnCamera = null;
    let toastEl = null;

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
        window.addEventListener('resize', posicionarVideos);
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

                <div class="video-palco" id="video-palco">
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

                <div class="video-toast" id="video-toast" style="display:none;"></div>
            </div>
        `;
        document.body.appendChild(overlay);

        palco = overlay.querySelector('#video-palco');
        statusEl = overlay.querySelector('#video-status');
        btnAtender = overlay.querySelector('#video-atender');
        btnRecusar = overlay.querySelector('#video-recusar');
        btnEncerrar = overlay.querySelector('#video-encerrar');
        btnMutar = overlay.querySelector('#video-mutar');
        btnCamera = overlay.querySelector('#video-camera');
        toastEl = overlay.querySelector('#video-toast');

        overlay.querySelector('#video-close').addEventListener('click', fechar);
        overlay.addEventListener('click', (e) => { if (e.target === overlay) fechar(); });

        btnAtender.addEventListener('click', atenderChamada);
        btnRecusar.addEventListener('click', recusarChamada);
        btnEncerrar.addEventListener('click', () => encerrarChamada(false));
        btnMutar.addEventListener('click', toggleMudo);
        btnCamera.addEventListener('click', toggleCamera);
    }

    // ---------- TOAST MOMENTÂNEO ----------
    let toastTimeout = null;
    function mostrarToast(msg, duracao = 3500) {
        if (!toastEl) return;
        toastEl.textContent = msg;
        toastEl.style.display = 'block';
        clearTimeout(toastTimeout);
        toastTimeout = setTimeout(() => {
            toastEl.style.display = 'none';
        }, duracao);
    }

    // ---------- FIREBASE ----------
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
        const localEl = overlay.querySelector('#video-local');
        if (localEl) localEl.style.display = 'none';
    }

    function fechar() {
        if (!overlay) return;
        encerrarChamada(false, true);
        if (window.__unsubVideoAdv) { try { window.__unsubVideoAdv(); } catch (_) {} window.__unsubVideoAdv = null; }
        overlay.classList.remove('show');
        document.body.style.overflow = '';
    }

    // ---------- POSICIONAR VÍDEOS REMOTOS AO REDOR DO CENTRO ----------
    function posicionarVideos() {
        if (!palco) return;

        const wrappers = Array.from(palco.querySelectorAll('.video-wrapper'));
        const total = wrappers.length;
        if (total === 0) return;

        const largura = palco.clientWidth;
        const altura = palco.clientHeight;
        const cx = largura / 2;
        const cy = altura / 2;

        // Raio da órbita (distância do centro até o centro de cada vídeo)
        const raioX = Math.min(largura * 0.38, 170);
        const raioY = Math.min(altura * 0.38, 130);

        wrappers.forEach((wrapper, i) => {
            // Distribui em círculo ao redor do centro
            // Começa no topo (-90°) e gira no sentido horário
            const angulo = (-Math.PI / 2) + (i * (2 * Math.PI / total));
            const x = cx + raioX * Math.cos(angulo);
            const y = cy + raioY * Math.sin(angulo);
            wrapper.style.left = `${x}px`;
            wrapper.style.top = `${y}px`;
        });
    }

    // ---------- GERENCIAR VÍDEO REMOTO NA TELA ----------
    function adicionarVideoRemoto(uid, nome, stream) {
        let peer = peers.get(uid);
        if (!peer) {
            // Cria wrapper para posicionar vídeo + label
            const wrapper = document.createElement('div');
            wrapper.className = 'video-wrapper';
            wrapper.dataset.uid = uid;

            const videoEl = document.createElement('video');
            videoEl.className = 'video-balao video-remoto';
            videoEl.autoplay = true;
            videoEl.playsInline = true;
            wrapper.appendChild(videoEl);

            const label = document.createElement('div');
            label.className = 'video-label';
            label.textContent = nome || 'Usuário';
            wrapper.appendChild(label);

            palco.appendChild(wrapper);
            peer = { videoEl, wrapper, nome, stream: null };
            peers.set(uid, peer);
        }
        peer.videoEl.srcObject = stream;
        peer.stream = stream;
        peer.videoEl.style.display = 'block';

        // Recalcula posições sempre que alguém entra/sai
        posicionarVideos();
    }

    function removerVideoRemoto(uid) {
        const peer = peers.get(uid);
        if (!peer) return;
        if (peer.wrapper && peer.wrapper.parentNode) {
            peer.wrapper.parentNode.removeChild(peer.wrapper);
        }
        peers.delete(uid);
        posicionarVideos();
    }

    // ---------- WEBRTC: CRIAR PEER CONNECTION ----------
    function criarPeerConnection(uid, nome, criouOffer) {
        const pc = new RTCPeerConnection(ICE_SERVERS);

        localStream.getTracks().forEach((track) => {
            pc.addTrack(track, localStream);
        });

        pc.ontrack = (event) => {
            const stream = event.streams[0];
            adicionarVideoRemoto(uid, nome, stream);
        };

        pc.onicecandidate = (event) => {
            if (event.candidate) {
                const parId = [meuUser.id, uid].sort().join('_');
                import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
                    fs.setDoc(fs.doc(db, "chamadas", salaAtual, "candidatos", parId), {
                        de: meuUser.id,
                        para: uid,
                        candidate: event.candidate.toJSON()
                    }, { merge: true }).catch(() => {});
                });
            }
        };

        const peer = { pc, nome, criouOffer, videoEl: null, wrapper: null, stream: null };
        peers.set(uid, peer);
        return peer;
    }

    // ---------- INICIAR CHAMADA (cria a sala) ----------
    async function iniciarChamada(alvo) {
        if (!db || !meuUser?.id) return;
        salaAtual = 'chamada_' + meuUser.id + '_' + Date.now();
        overlay.querySelector('#video-adversarios').style.display = 'none';
        statusEl.textContent = `Ligando para ${alvo.name}...`;
        btnEncerrar.style.display = 'inline-block';

        try {
            localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
            const localEl = overlay.querySelector('#video-local');
            localEl.srcObject = localStream;
            localEl.style.display = 'block';
        } catch (e) {
            console.error('Erro getUserMedia:', e);
            statusEl.textContent = 'Erro ao acessar câmera/microfone.';
            salaAtual = null;
            overlay.querySelector('#video-adversarios').style.display = 'block';
            btnEncerrar.style.display = 'none';
            return;
        }

        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            const { doc, setDoc, onSnapshot } = fs;
            setDoc(doc(db, "chamadas", salaAtual), {
                criadorId: meuUser.id,
                criadorNome: meuUser.name,
                calleeId: alvo.id,
                calleeNome: alvo.name,
                status: 'chamando',
                criadaEm: Date.now(),
                participantes: {
                    [meuUser.id]: { nome: meuUser.name, entrouEm: Date.now() }
                }
            });

            unsubSala = onSnapshot(doc(db, "chamadas", salaAtual), (snap) => {
                if (!snap.exists()) return;
                const data = snap.data();

                if (data.status === 'ativa') {
                    statusEl.textContent = 'Chamada ativa';
                    btnEncerrar.style.display = 'inline-block';
                    btnMutar.style.display = 'inline-block';
                    btnCamera.style.display = 'inline-block';
                    iniciarSignalingParaParticipantes(data.participantes || {});
                }

                if (data.status === 'recusada') {
                    mostrarToast(`${alvo.name} recusou a chamada`);
                    encerrarChamada(true);
                }

                if (data.status === 'encerrada') {
                    const quem = data.encerradaPorNome || 'O outro usuário';
                    mostrarToast(`${quem} encerrou a chamada`);
                    encerrarChamada(true);
                }
            });
        });
    }

    // ---------- ATENDER CHAMADA (entra na sala) ----------
    async function atenderChamada() {
        if (!salaAtual) return;

        try {
            localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
            const localEl = overlay.querySelector('#video-local');
            localEl.srcObject = localStream;
            localEl.style.display = 'block';
        } catch (e) {
            console.error('Erro getUserMedia:', e);
            statusEl.textContent = 'Erro ao acessar câmera/microfone.';
            salaAtual = null;
            btnAtender.style.display = 'none';
            btnRecusar.style.display = 'none';
            overlay.querySelector('#video-adversarios').style.display = 'block';
            return;
        }

        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            const { doc, getDoc, updateDoc, onSnapshot, setDoc } = fs;

            getDoc(doc(db, "chamadas", salaAtual)).then(async (snap) => {
                if (!snap.exists()) return;
                const data = snap.data();

                await setDoc(doc(db, "chamadas", salaAtual), {
                    status: 'ativa',
                    participantes: {
                        ...(data.participantes || {}),
                        [meuUser.id]: { nome: meuUser.name, entrouEm: Date.now() }
                    }
                }, { merge: true });

                unsubSala = onSnapshot(doc(db, "chamadas", salaAtual), (snap2) => {
                    if (!snap2.exists()) return;
                    const d = snap2.data();

                    if (d.status === 'encerrada') {
                        const quem = d.encerradaPorNome || 'O outro usuário';
                        mostrarToast(`${quem} encerrou a chamada`);
                        encerrarChamada(true);
                        return;
                    }

                    iniciarSignalingParaParticipantes(d.participantes || {});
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

    // ---------- SIGNALING: CONECTAR A TODOS OS PARTICIPANTES ----------
    let signalingIniciado = false;
    function iniciarSignalingParaParticipantes(participantes) {
        if (!signalingIniciado) {
            signalingIniciado = true;
            escutarSinais();
            escutarCandidatos();
        }

        Object.keys(participantes).forEach((uid) => {
            if (uid === meuUser.id) return;
            if (peers.has(uid)) return;

            const nome = participantes[uid]?.nome || 'Usuário';
            const criouOffer = meuUser.id < uid;
            const peer = criarPeerConnection(uid, nome, criouOffer);
            peer.nome = nome;

            if (criouOffer) {
                criarOfferPara(uid);
            }
        });

        peers.forEach((peer, uid) => {
            if (!participantes[uid]) {
                fecharPeer(uid);
            }
        });
    }

    async function criarOfferPara(uid) {
        const peer = peers.get(uid);
        if (!peer) return;
        try {
            const offer = await peer.pc.createOffer();
            await peer.pc.setLocalDescription(offer);
            const parId = [meuUser.id, uid].sort().join('_');
            import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
                fs.setDoc(fs.doc(db, "chamadas", salaAtual, "sinais", parId), {
                    de: meuUser.id,
                    para: uid,
                    type: 'offer',
                    sdp: offer.sdp
                });
            });
        } catch (e) {
            console.error('Erro ao criar offer:', e);
        }
    }

    function escutarSinais() {
        if (unsubSinais) unsubSinais();
        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            const { collection, onSnapshot } = fs;
            unsubSinais = onSnapshot(collection(db, "chamadas", salaAtual, "sinais"), (snap) => {
                snap.docChanges().forEach(async (change) => {
                    if (change.type !== 'added' && change.type !== 'modified') return;
                    const data = change.doc.data();
                    if (data.para !== meuUser.id) return;
                    if (data.de === meuUser.id) return;

                    const uid = data.de;
                    const participantes = await obterParticipantes();
                    const nome = participantes[uid]?.nome || 'Usuário';

                    let peer = peers.get(uid);
                    if (!peer) {
                        peer = criarPeerConnection(uid, nome, false);
                    }

                    if (data.type === 'offer') {
                        await peer.pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: data.sdp }));
                        const answer = await peer.pc.createAnswer();
                        await peer.pc.setLocalDescription(answer);
                        const parId = [meuUser.id, uid].sort().join('_');
                        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs2) => {
                            fs2.setDoc(fs2.doc(db, "chamadas", salaAtual, "sinais", parId), {
                                de: meuUser.id,
                                para: uid,
                                type: 'answer',
                                sdp: answer.sdp
                            });
                        });
                    } else if (data.type === 'answer') {
                        if (!peer.pc.currentRemoteDescription) {
                            await peer.pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: data.sdp }));
                        }
                    }
                });
            });
        });
    }

    function escutarCandidatos() {
        if (unsubCandidatos) unsubCandidatos();
        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            const { collection, onSnapshot } = fs;
            unsubCandidatos = onSnapshot(collection(db, "chamadas", salaAtual, "candidatos"), (snap) => {
                snap.docChanges().forEach(async (change) => {
                    if (change.type !== 'added' && change.type !== 'modified') return;
                    const data = change.doc.data();
                    if (data.para !== meuUser.id) return;
                    if (data.de === meuUser.id) return;

                    const uid = data.de;
                    const peer = peers.get(uid);
                    if (!peer) return;
                    try {
                        await peer.pc.addIceCandidate(new RTCIceCandidate(data.candidate));
                    } catch (e) {
                        console.warn('Erro ao adicionar candidato:', e);
                    }
                });
            });
        });
    }

    async function obterParticipantes() {
        return new Promise((resolve) => {
            import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
                fs.getDoc(fs.doc(db, "chamadas", salaAtual)).then((snap) => {
                    if (snap.exists()) resolve(snap.data().participantes || {});
                    else resolve({});
                });
            });
        });
    }

    function fecharPeer(uid) {
        const peer = peers.get(uid);
        if (!peer) return;
        try { peer.pc.close(); } catch (_) {}
        removerVideoRemoto(uid);
        peers.delete(uid);
    }

    // ---------- RECEBER CONVITE ----------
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

                        if (!overlay.classList.contains('show')) abrir();
                        salaAtual = chamada.id;
                        statusEl.textContent = `${chamada.criadorNome} está ligando...`;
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

    function recusarChamada() {
        if (!salaAtual) return;
        import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
            fs.updateDoc(fs.doc(db, "chamadas", salaAtual), {
                status: 'recusada',
                encerradaPor: meuUser.id,
                encerradaPorNome: meuUser.name
            }).catch(() => {});
        });
        encerrarChamada(true);
    }

    // ---------- ENCERRAR CHAMADA ----------
    function encerrarChamada(remoto = false, fecharOverlay = false) {
        if (encerrando) return;
        encerrando = true;

        peers.forEach((_, uid) => fecharPeer(uid));

        if (localStream) {
            localStream.getTracks().forEach((t) => t.stop());
            localStream = null;
        }
        const localEl = overlay?.querySelector('#video-local');
        if (localEl) { localEl.srcObject = null; localEl.style.display = 'none'; }

        if (unsubSinais) { try { unsubSinais(); } catch (_) {} unsubSinais = null; }
        if (unsubCandidatos) { try { unsubCandidatos(); } catch (_) {} unsubCandidatos = null; }

        if (!remoto && salaAtual && db) {
            import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
                fs.updateDoc(fs.doc(db, "chamadas", salaAtual), {
                    status: 'encerrada',
                    encerradaPor: meuUser.id,
                    encerradaPorNome: meuUser.name
                }).catch(() => {});
            });
        }

        if (salaAtual && db) {
            const salaParaApagar = salaAtual;
            import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js").then((fs) => {
                setTimeout(() => {
                    fs.deleteDoc(fs.doc(db, "chamadas", salaParaApagar)).catch(() => {});
                }, 1000);
            });
        }

        if (unsubSala) { try { unsubSala(); } catch (_) {} unsubSala = null; }

        salaAtual = null;
        signalingIniciado = false;

        if (overlay && !fecharOverlay) {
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