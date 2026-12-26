// ============================================================
// CHAMADA DE VÍDEO P2P (WebRTC + Firestore signaling)
// + MODO PICTURE-IN-PICTURE (estilo Google Meet)
// + PiP ARRASTÁVEL (mouse + toque)
// + RECONEXÃO AUTOMÁTICA APÓS F5 (com retry + timeout)
// + HEARTBEAT para detectar queda do oponente
// + 🔊 SONS DE CHAMADA (ringtone, ringback, encerrar)
// + 🟢 STATUS DE CONEXÃO INTELIGENTE (com debounce)
// + 📱 ADAPTADO PARA MOBILE (iOS Safari + Android Chrome)
// ============================================================
const VideoChamada = (() => {
let db = null;
let meuUser = null;
let fsMod = null;
let peerConnection = null;
let localStream = null;
let remoteStream = null;
let salaAtual = null;
let meuPapel = null;
let unsubSala = null;
let unsubConvites = null;
let alvoAtual = null;
let encerrando = false;
// Controle de ICE e renegociação
 let candidatosProcessados = new Set();
 let ultimaRenegociacaoProcessada = null;
 let ultimoAnswerProcessado = null;
 // Retry e timeout de reconexão
 let retryCount = 0;
 const MAX_RETRIES = 3;
 const RETRY_DELAY = 2000;
 let reconexaoTimeout = null;
 const RECONEXAO_TIMEOUT_MS = 15000;
 // Heartbeat
 let heartbeatInterval = null;
 const HEARTBEAT_INTERVAL = 5000;
 let ultimoHeartbeatRemoto = 0;
 let heartbeatCheckInterval = null;
 // 🟢 NOVO: timeout maior para evitar falsos "desconectado"
 const HEARTBEAT_TIMEOUT = 30000;
 // Estado de mídia
 let estadoMidia = { mudo: false, cameraOff: false };
 // 🟢 NOVO: Debounce do status de conexão
 let conexaoEstadoAtual = '';
 let conexaoDebounceTimer = null;
 let conexaoUltimaMudancaReal = 0;
 const CONEXAO_DEBOUNCE_MS = 2500; // espera 2.5s antes de marcar "desconectado"
 // 📱 Detecção de mobile e iOS
 const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
 const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
 const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
 // 📱 Controle de background/foreground
 let estavaEmBackground = false;
 let backgroundTimestamp = 0;
 // 📱 Orientação
 let orientacaoAtual = 'portrait';
 // 🔊 NOVO: Controle de sons
 let audioCtx = null;
 let somRingtoneNodes = null; // {osc, gain}
 let somRingbackNodes = null;
 let somAtenderTimeout = null;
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
 // UI — PiP
 let pipBox = null;
 let pipVideo = null;
 let pipVideoLocal = null;
 let pipStatus = null;
 let pipBadge = null;
 let modoPip = false;
 // Indicador de conexão
 let indicadorConexao = null;
 const FIRESTORE_URL = "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
 const ICE_SERVERS = {
     iceServers: [
         { urls: 'stun:stun.l.google.com:19302' },
         { urls: 'stun:stun1.l.google.com:19302' },
         { urls: 'stun:stun2.l.google.com:19302' },
         { urls: 'stun:stun3.l.google.com:19302' },
         { urls: 'stun:stun4.l.google.com:19302' }
     ]
 };
 const getFs = () => {
     return fsMod
         ? Promise.resolve(fsMod)
         : import(FIRESTORE_URL).then((fs) => { fsMod = fs; return fs; });
 };
 // ==========================================================
 // 🔊 SISTEMA DE SONS (Web Audio API — sem arquivos externos)
 // ==========================================================
 function getAudioCtx() {
     if (!audioCtx) {
         try {
             const Ctx = window.AudioContext || window.webkitAudioContext;
             if (Ctx) audioCtx = new Ctx();
         } catch (_) {}
     }
     // 📱 iOS exige resume após interação
     if (audioCtx && audioCtx.state === 'suspended') {
         audioCtx.resume().catch(() => {});
     }
     return audioCtx;
 }
 // 🔊 Ringtone de chamada RECEBIDA (tom duplo alternado estilo telefone)
 function tocarRingtone() {
     pararRingtone();
     const ctx = getAudioCtx();
     if (!ctx) return;
     const osc1 = ctx.createOscillator();
     const osc2 = ctx.createOscillator();
     const gain = ctx.createGain();
     osc1.type = 'sine';
     osc2.type = 'sine';
     osc1.frequency.value = 440;
     osc2.frequency.value = 480;
     gain.gain.value = 0;
     osc1.connect(gain);
     osc2.connect(gain);
     gain.connect(ctx.destination);
     // Padrão: toca 1.5s, silencia 1.5s (ring clássico)
     const now = ctx.currentTime;
     const ciclo = 3;
     for (let i = 0; i < 20; i++) {
         const t = now + i * ciclo;
         gain.gain.setValueAtTime(0, t);
         gain.gain.linearRampToValueAtTime(0.15, t + 0.05);
         gain.gain.setValueAtTime(0.15, t + 1.5);
         gain.gain.linearRampToValueAtTime(0, t + 1.6);
     }
     osc1.start(now);
     osc2.start(now);
     osc1.stop(now + 60);
     osc2.stop(now + 60);
     somRingtoneNodes = { osc1, osc2, gain };
 }
 function pararRingtone() {
     if (!somRingtoneNodes) return;
     try {
         somRingtoneNodes.osc1.stop();
         somRingtoneNodes.osc2.stop();
     } catch (_) {}
     somRingtoneNodes = null;
 }
 // 🔊 Ringback de chamada SAINDO (tom único intermitente)
 function tocarRingback() {
     pararRingback();
     const ctx = getAudioCtx();
     if (!ctx) return;
     const osc = ctx.createOscillator();
     const gain = ctx.createGain();
     osc.type = 'sine';
     osc.frequency.value = 440;
     gain.gain.value = 0;
     osc.connect(gain);
     gain.connect(ctx.destination);
     const now = ctx.currentTime;
     const ciclo = 4; // 2s toca + 2s silêncio (padrão BR)
     for (let i = 0; i < 15; i++) {
         const t = now + i * ciclo;
         gain.gain.setValueAtTime(0, t);
         gain.gain.linearRampToValueAtTime(0.12, t + 0.05);
         gain.gain.setValueAtTime(0.12, t + 2);
         gain.gain.linearRampToValueAtTime(0, t + 2.05);
     }
     osc.start(now);
     osc.stop(now + 60);
     somRingbackNodes = { osc, gain };
 }
 function pararRingback() {
     if (!somRingbackNodes) return;
     try { somRingbackNodes.osc.stop(); } catch (_) {}
     somRingbackNodes = null;
 }
 // 🔊 Beep curto ao ATENDER
 function tocarSomAtender() {
     const ctx = getAudioCtx();
     if (!ctx) return;
     const osc = ctx.createOscillator();
     const gain = ctx.createGain();
     osc.type = 'sine';
     osc.frequency.value = 880;
     gain.gain.value = 0;
     osc.connect(gain);
     gain.connect(ctx.destination);
     const now = ctx.currentTime;
     gain.gain.setValueAtTime(0, now);
     gain.gain.linearRampToValueAtTime(0.2, now + 0.02);
     gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
     osc.start(now);
     osc.stop(now + 0.3);
 }
 // 🔊 Tom grave ao ENCERRAR
 function tocarSomEncerrar() {
     const ctx = getAudioCtx();
     if (!ctx) return;
     const osc = ctx.createOscillator();
     const gain = ctx.createGain();
     osc.type = 'sine';
     osc.frequency.setValueAtTime(600, ctx.currentTime);
     osc.frequency.exponentialRampToValueAtTime(200, ctx.currentTime + 0.4);
     gain.gain.value = 0;
     osc.connect(gain);
     gain.connect(ctx.destination);
     const now = ctx.currentTime;
     gain.gain.setValueAtTime(0, now);
     gain.gain.linearRampToValueAtTime(0.2, now + 0.03);
     gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
     osc.start(now);
     osc.stop(now + 0.55);
 }
 // 🔊 Beep de mensagem/erro
 function tocarSomErro() {
     const ctx = getAudioCtx();
     if (!ctx) return;
     const osc = ctx.createOscillator();
     const gain = ctx.createGain();
     osc.type = 'square';
     osc.frequency.value = 220;
     gain.gain.value = 0;
     osc.connect(gain);
     gain.connect(ctx.destination);
     const now = ctx.currentTime;
     gain.gain.setValueAtTime(0, now);
     gain.gain.linearRampToValueAtTime(0.1, now + 0.02);
     gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
     osc.start(now);
     osc.stop(now + 0.25);
 }
 function pararTodosSons() {
     pararRingtone();
     pararRingback();
 }
 // ==========================================================
 // 📱 UTILITÁRIOS MOBILE
 // ==========================================================
 function forcarPlay(videoEl) {
     if (!videoEl) return;
     const playPromise = videoEl.play();
     if (playPromise !== undefined) {
         playPromise.catch((err) => {
             if (isIOS || isSafari) {
                 setTimeout(() => {
                     videoEl.play().catch(() => {});
                 }, 100);
             }
         });
     }
 }
 function detectarOrientacao() {
     if (window.screen?.orientation) {
         orientacaoAtual = window.screen.orientation.type.includes('portrait') ? 'portrait' : 'landscape';
     } else {
         orientacaoAtual = window.innerHeight > window.innerWidth ? 'portrait' : 'landscape';
     }
     if (pipBox) {
         pipBox.classList.toggle('landscape', orientacaoAtual === 'landscape');
         pipBox.classList.toggle('portrait', orientacaoAtual === 'portrait');
     }
     if (overlay) {
         overlay.classList.toggle('landscape', orientacaoAtual === 'landscape');
         overlay.classList.toggle('portrait', orientacaoAtual === 'portrait');
     }
 }
 function aplicarViewportFix() {
     const vh = window.innerHeight * 0.01;
     document.documentElement.style.setProperty('--vh', `${vh}px`);
 }
 function vibrar(pattern) {
     if (isMobile && navigator.vibrate) {
         navigator.vibrate(pattern);
     }
 }
 // ==========================================================
 // 📱 VISIBILITY CHANGE
 // ==========================================================
 function configurarVisibilityChange() {
     document.addEventListener('visibilitychange', () => {
         if (document.hidden) {
             estavaEmBackground = true;
             backgroundTimestamp = Date.now();
         } else {
             if (estavaEmBackground && salaAtual && peerConnection) {
                 const tempoFora = Date.now() - backgroundTimestamp;
                 estavaEmBackground = false;
                 if (tempoFora > 10000) {
                     console.log(`[VideoChamada] Voltou do background após ${tempoFora}ms, reconectando...`);
                     atualizarTextoStatus('Reconectando após retorno...');
                     setIndicadorConexao('reconectando');
                     tentarRenegociacao();
                 } else if (peerConnection.connectionState === 'failed' || peerConnection.connectionState === 'disconnected') {
                     tentarRenegociacao();
                 }
             }
         }
     });
     if (isIOS) {
         window.addEventListener('pagehide', () => {
             if (salaAtual) salvarEstadoVideo();
         });
         window.addEventListener('pageshow', () => {
             if (salaAtual && peerConnection?.connectionState !== 'connected') {
                 tentarRenegociacao();
             }
         });
     }
 }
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
             exibicao: modoPip ? 'pip' : 'modal',
             estadoMidia: { ...estadoMidia },
             timestamp: Date.now()
         }));
     } catch (_) {}
 }
 function limparEstadoVideo() {
     sessionStorage.removeItem("video-chamada-estado");
     sessionStorage.removeItem("video-chamada-ativa");
     limparHeartbeat();
     limparTimeoutReconexao();
     pararTodosSons();
 }
 // ==========================================================
 // TIMEOUT E HEARTBEAT
 // ==========================================================
 function iniciarTimeoutReconexao() {
     limparTimeoutReconexao();
     reconexaoTimeout = setTimeout(() => {
         if (retryCount < MAX_RETRIES) {
             retryCount++;
             atualizarTextoStatus(`Tentativa ${retryCount}/${MAX_RETRIES} de reconexão...`);
             tentarRenegociacao();
         } else {
             atualizarTextoStatus('Não foi possível reconectar. Chamada encerrada.');
             tocarSomEncerrar();
             setTimeout(() => encerrarChamada(false), 3000);
         }
     }, RECONEXAO_TIMEOUT_MS);
 }
 function limparTimeoutReconexao() {
     if (reconexaoTimeout) {
         clearTimeout(reconexaoTimeout);
         reconexaoTimeout = null;
     }
 }
 function iniciarHeartbeat() {
     limparHeartbeat();
     ultimoHeartbeatRemoto = Date.now();
     heartbeatInterval = setInterval(() => {
         if (!salaAtual || !db) return;
         getFs().then((fs) => {
             fs.updateDoc(fs.doc(db, "chamadas", salaAtual), {
                 [`heartbeat.${meuUser.id}`]: Date.now()
             }).catch(() => {});
         });
     }, HEARTBEAT_INTERVAL);
     heartbeatCheckInterval = setInterval(() => {
         const tempoSemResposta = Date.now() - ultimoHeartbeatRemoto;
         if (tempoSemResposta > HEARTBEAT_TIMEOUT) {
             // 🟢 Só marca como desconectado após confirmação prolongada
             setIndicadorConexao('desconectado');
             atualizarTextoStatus('Oponente parece ter se desconectado...');
         } else if (tempoSemResposta > HEARTBEAT_TIMEOUT * 0.6) {
             // 🟢 Estado intermediário: conexão fraca
             setIndicadorConexao('fraco');
         }
     }, HEARTBEAT_INTERVAL);
 }
 function limparHeartbeat() {
     if (heartbeatInterval) {
         clearInterval(heartbeatInterval);
         heartbeatInterval = null;
     }
     if (heartbeatCheckInterval) {
         clearInterval(heartbeatCheckInterval);
         heartbeatCheckInterval = null;
     }
 }
 function processarHeartbeatRemoto(data) {
     if (!data?.heartbeat || !meuUser?.id) return;
     const meuId = meuUser.id;
     for (const [uid, ts] of Object.entries(data.heartbeat)) {
         if (uid !== meuId && typeof ts === 'number') {
             ultimoHeartbeatRemoto = Math.max(ultimoHeartbeatRemoto, ts);
         }
     }
 }
 // ==========================================================
 // 🟢 INDICADOR DE CONEXÃO (com debounce inteligente)
 // ==========================================================
 function setIndicadorConexao(estado) {
     if (!indicadorConexao) return;
     // 🟢 "conectado" sempre passa instantaneamente
     if (estado === 'conectado') {
         if (conexaoDebounceTimer) {
             clearTimeout(conexaoDebounceTimer);
             conexaoDebounceTimer = null;
         }
         aplicarEstadoConexao('conectado');
         return;
     }
     // 🟢 "reconectando" também é imediato
     if (estado === 'reconectando') {
         if (conexaoDebounceTimer) {
             clearTimeout(conexaoDebounceTimer);
             conexaoDebounceTimer = null;
         }
         aplicarEstadoConexao('reconectando');
         return;
     }
     // 🟢 "desconectado" e "fraco" têm debounce — só aplica se persistir
     if (estado === 'desconectado' || estado === 'fraco') {
         // Se já estava nesse estado, não precisa re-debouncer
         if (conexaoEstadoAtual === estado) return;
         // Se estava "conectado" e mudou para "fraco/desconectado", aguarda
         if (conexaoEstadoAtual === 'conectado' || conexaoEstadoAtual === '') {
             if (conexaoDebounceTimer) clearTimeout(conexaoDebounceTimer);
             conexaoDebounceTimer = setTimeout(() => {
                 // Só aplica se ainda não voltou para "conectado"
                 if (conexaoEstadoAtual !== 'conectado') {
                     aplicarEstadoConexao(estado);
                 }
                 conexaoDebounceTimer = null;
             }, CONEXAO_DEBOUNCE_MS);
             return;
         }
     }
     aplicarEstadoConexao(estado);
 }
 function aplicarEstadoConexao(estado) {
     if (conexaoEstadoAtual === estado) return;
     conexaoEstadoAtual = estado;
     conexaoUltimaMudancaReal = Date.now();
     indicadorConexao.className = 'video-conexao-indicator conexao-' + estado;
     const labels = {
         conectado: '● Conectado',
         reconectando: '◌ Reconectando...',
         desconectado: '○ Desconectado',
         fraco: '◐ Conexão fraca'
     };
     indicadorConexao.textContent = labels[estado] || '';
 }
 // ==========================================================
 // INICIALIZAÇÃO
 // ==========================================================
 function init() {
     aplicarViewportFix();
     window.addEventListener('resize', aplicarViewportFix);
     window.addEventListener('orientationchange', () => {
         setTimeout(detectarOrientacao, 200);
         setTimeout(aplicarViewportFix, 200);
     });
     detectarOrientacao();
     configurarVisibilityChange();
     // 🔊 Inicializa AudioContext no primeiro toque do usuário (iOS)
     const initAudioOnInteraction = () => {
         getAudioCtx();
         document.removeEventListener('touchstart', initAudioOnInteraction);
         document.removeEventListener('click', initAudioOnInteraction);
     };
     document.addEventListener('touchstart', initAudioOnInteraction, { once: true, passive: true });
     document.addEventListener('click', initAudioOnInteraction, { once: true });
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
     if (isMobile) overlay.classList.add('is-mobile');
     if (isIOS) overlay.classList.add('is-ios');
     overlay.innerHTML = `
         <div class="video-modal" role="dialog" aria-modal="true">
             <div class="video-header">
                 <h2>Chamada de Vídeo</h2>
                 <div class="video-header-actions">
                     <span class="video-conexao-indicator" id="video-conexao-indicator"></span>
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
                 <video id="video-remoto" class="video-balao video-remoto"
                        autoplay playsinline muted
                        x5-playsinline="" webkit-playsinline=""
                        x5-video-player-type="h5"></video>
                 <video id="video-local" class="video-balao video-local"
                        autoplay playsinline muted
                        x5-playsinline="" webkit-playsinline=""
                        x5-video-player-type="h5"></video>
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
     indicadorConexao = overlay.querySelector('#video-conexao-indicator');
     if (videoRemoto) videoRemoto.muted = false;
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
     btnAtender.addEventListener('click', () => { vibrar(50); atenderChamada(); });
     btnRecusar.addEventListener('click', () => { vibrar(100); recusarChamada(); });
     btnEncerrar.addEventListener('click', () => { vibrar(100); encerrarChamada(false); });
     btnMutar.addEventListener('click', () => { vibrar(30); toggleMudo(); });
     btnCamera.addEventListener('click', () => { vibrar(30); toggleCamera(); });
     if (isMobile) {
         let longPressTimer = null;
         videoRemoto.addEventListener('touchstart', (e) => {
             longPressTimer = setTimeout(() => {
                 if (salaAtual && !modoPip) {
                     vibrar(50);
                     entrarModoPip();
                 }
             }, 600);
         }, { passive: true });
         videoRemoto.addEventListener('touchend', () => clearTimeout(longPressTimer));
         videoRemoto.addEventListener('touchmove', () => clearTimeout(longPressTimer));
     } else {
         videoRemoto.addEventListener('dblclick', () => {
             if (salaAtual && !modoPip) entrarModoPip();
         });
     }
     videoRemoto.title = isMobile ? 'Toque longo para minimizar' : 'Duplo clique para minimizar';
 }
 function criarPipBox() {
     if (document.getElementById('video-pip')) return;
     pipBox = document.createElement('div');
     pipBox.id = 'video-pip';
     pipBox.className = 'video-pip';
     if (isMobile) pipBox.classList.add('is-mobile');
     if (isIOS) pipBox.classList.add('is-ios');
     pipBox.setAttribute('role', 'button');
     pipBox.setAttribute('aria-label', 'Voltar para a chamada de vídeo');
     pipBox.title = isMobile ? 'Toque para voltar • Arraste para mover' : 'Clique para voltar • Arraste para mover';
     pipBox.innerHTML = `
         <div class="video-pip-videos">
             <video class="video-pip-remoto" id="video-pip-remoto"
                    autoplay playsinline muted
                    x5-playsinline="" webkit-playsinline=""></video>
             <video class="video-pip-local" id="video-pip-local"
                    autoplay playsinline muted
                    x5-playsinline="" webkit-playsinline=""></video>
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
     if (pipVideo) pipVideo.muted = false;
     restaurarPosicaoPip();
     configurarDragPip();
     pipBox.addEventListener('click', () => {
         if (pipBox.dataset.arrastou === '1') {
             pipBox.dataset.arrastou = '0';
             return;
         }
         vibrar(30);
         sairModoPip();
     });
     detectarOrientacao();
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
             if (isMobile) snapPipToEdge();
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
     const ajustarPipNoResize = () => {
         if (!pipBox.classList.contains('show')) return;
         const rect = pipBox.getBoundingClientRect();
         if (rect.right > window.innerWidth) {
             pipBox.style.left = (window.innerWidth - rect.width - 8) + 'px';
         }
         if (rect.bottom > window.innerHeight) {
             pipBox.style.top = (window.innerHeight - rect.height - 8) + 'px';
         }
         if (rect.left < 0) pipBox.style.left = '8px';
         if (rect.top < 0) pipBox.style.top = '8px';
     };
     window.addEventListener('resize', ajustarPipNoResize);
     window.addEventListener('orientationchange', () => {
         setTimeout(ajustarPipNoResize, 300);
     });
     if (window.visualViewport) {
         window.visualViewport.addEventListener('resize', ajustarPipNoResize);
     }
 }
 function snapPipToEdge() {
     if (!pipBox) return;
     const rect = pipBox.getBoundingClientRect();
     const centerX = rect.left + rect.width / 2;
     const metadeTela = window.innerWidth / 2;
     pipBox.style.transition = 'left 0.2s ease, top 0.2s ease';
     if (centerX < metadeTela) {
         pipBox.style.left = '8px';
     } else {
         pipBox.style.left = (window.innerWidth - rect.width - 8) + 'px';
     }
     const novoTop = Math.max(8, Math.min(rect.top, window.innerHeight - rect.height - 8));
     pipBox.style.top = novoTop + 'px';
     setTimeout(() => {
         pipBox.style.transition = '';
         salvarPosicaoPip();
     }, 250);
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
             const w = rect.width || (isMobile ? 140 : 220);
             const h = rect.height || (isMobile ? 200 : 150);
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
     if (salaAtual && peerConnection) {
         sairModoPip();
         return;
     }
     overlay.classList.add('show');
     if (!isMobile) document.body.style.overflow = 'hidden';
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
     if (pipVideo) {
         pipVideo.srcObject = remoteStream || videoRemoto.srcObject || null;
         forcarPlay(pipVideo);
     }
     if (pipVideoLocal) {
         pipVideoLocal.srcObject = localStream || videoLocal.srcObject || null;
         forcarPlay(pipVideoLocal);
     }
     if (videoRemoto) videoRemoto.srcObject = null;
     if (videoLocal) videoLocal.srcObject = null;
     overlay.classList.remove('show');
     document.body.style.overflow = '';
     pipBox.classList.add('show');
     salvarEstadoVideo();
 }
 function sairModoPip() {
     modoPip = false;
     if (videoRemoto) {
         videoRemoto.srcObject = remoteStream || pipVideo?.srcObject || null;
         forcarPlay(videoRemoto);
     }
     if (videoLocal) {
         videoLocal.srcObject = localStream || pipVideoLocal?.srcObject || null;
         if (localStream) videoLocal.style.display = 'block';
         forcarPlay(videoLocal);
     }
     if (pipVideo) pipVideo.srcObject = null;
     if (pipVideoLocal) pipVideoLocal.srcObject = null;
     if (pipBox) pipBox.classList.remove('show');
     overlay.classList.add('show');
     if (!isMobile) document.body.style.overflow = 'hidden';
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
     peerConnection = new RTCPeerConnection(ICE_SERVERS);
     if (localStream) {
         localStream.getTracks().forEach((track) => {
             peerConnection.addTrack(track, localStream);
         });
     }
     peerConnection.onconnectionstatechange = () => {
         const state = peerConnection?.connectionState;
         switch (state) {
             case 'connected':
                 setIndicadorConexao('conectado');
                 retryCount = 0;
                 limparTimeoutReconexao();
                 break;
             case 'disconnected':
                 // 🟢 Não marca fraco imediatamente — pode ser transitório
                 setIndicadorConexao('fraco');
                 break;
             case 'failed':
                 // 🟢 Só marca desconectado se não estiver em reconexão ativa
                 if (salaAtual && !encerrando) {
                     atualizarTextoStatus('Conexão perdida. Tentando reconectar...');
                     setIndicadorConexao('reconectando');
                     tentarRenegociacao();
                 }
                 break;
         }
     };
     peerConnection.oniceconnectionstatechange = () => {
         const state = peerConnection?.iceConnectionState;
         if (state === 'checking') setIndicadorConexao('reconectando');
         else if (state === 'connected' || state === 'completed') setIndicadorConexao('conectado');
         else if (state === 'disconnected') setIndicadorConexao('fraco');
         else if (state === 'failed') setIndicadorConexao('reconectando');
     };
     peerConnection.ontrack = (event) => {
         remoteStream = event.streams[0];
         if (modoPip) {
             if (pipVideo) {
                 pipVideo.srcObject = remoteStream;
                 forcarPlay(pipVideo);
             }
         } else {
             videoRemoto.srcObject = remoteStream;
             videoRemoto.style.display = 'block';
             forcarPlay(videoRemoto);
         }
         atualizarTextoStatus('Chamada ativa');
         setIndicadorConexao('conectado');
     };
     peerConnection.onicecandidate = (event) => {
         if (event.candidate && salaAtual) {
             const candJson = event.candidate.toJSON();
             candJson._from = meuUser?.id || '';
             candJson._ts = Date.now();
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
     if (!peerConnection.remoteDescription) {
         candidates.forEach((c) => {
             if (!c || c._from === meuUser?.id) return;
             const chave = `${c.candidate}_${c.sdpMid}_${c.sdpMLineIndex}`;
             if (!candidatosProcessados.has(chave)) {
                 filaCandidatosRemotos.push(c);
             }
         });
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
             .catch(err => console.warn('ICE candidate skipped:', err.message));
     });
 }
 // ==========================================================
 // RENEGOCIAÇÃO COM RETRY
 // ==========================================================
 async function tentarRenegociacao() {
     if (!salaAtual || !db || encerrando) return;
     if (retryCount >= MAX_RETRIES) {
         atualizarTextoStatus('Não foi possível reconectar. Chamada encerrada.');
         tocarSomEncerrar();
         setTimeout(() => encerrarChamada(false), 3000);
         return;
     }
     retryCount++;
     setIndicadorConexao('reconectando');
     atualizarTextoStatus(`Reconectando... (tentativa ${retryCount}/${MAX_RETRIES})`);
     try {
         criarPeerConnection();
         const novaOffer = await peerConnection.createOffer({ iceRestart: true });
         await peerConnection.setLocalDescription(novaOffer);
         const renegId = 'reneg_' + meuUser.id + '_' + Date.now();
         ultimaRenegociacaoProcessada = renegId;
         candidatosProcessados.clear();
         const fs = await getFs();
         const { doc, updateDoc } = fs;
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
         iniciarTimeoutReconexao();
     } catch (err) {
         console.error('Erro na renegociação:', err);
         setTimeout(() => tentarRenegociacao(), RETRY_DELAY);
     }
 }
 // ==========================================================
 // OUVINTE DA SALA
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
                     tocarSomEncerrar();
                     encerrarChamada(true);
                 }
                 return;
             }
             const data = snap.data();
             if (data.status === 'recusada' || data.status === 'encerrada') {
                 atualizarTextoStatus('Chamada encerrada');
                 tocarSomEncerrar();
                 encerrarChamada(true);
                 return;
             }
             processarHeartbeatRemoto(data);
             if (data.renegociacao &&
                 data.renegociacao.por !== meuUser?.id &&
                 data.renegociacao.id !== ultimaRenegociacaoProcessada &&
                 data.renegociacao.offer) {
                 ultimaRenegociacaoProcessada = data.renegociacao.id;
                 atualizarTextoStatus('Reconectando vídeo...');
                 setIndicadorConexao('reconectando');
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
             if (data.answer && peerConnection && peerConnection.signalingState === 'have-local-offer') {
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
                         limparTimeoutReconexao();
                         retryCount = 0;
                         processarCandidatosRemotos(data.candidates);
                     } catch (err) {
                         console.error('Erro ao definir remote description:', err);
                     }
                 }
             }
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
 // RECONEXÃO APÓS F5
 // ==========================================================
 async function reconectarChamadaAposReload() {
     const salvo = sessionStorage.getItem("video-chamada-estado");
     if (!salvo || !db || !meuUser?.id) return;
     let st;
     try { st = JSON.parse(salvo); } catch (_) { limparEstadoVideo(); return; }
     if (!st?.salaAtual || !st?.meuPapel) { limparEstadoVideo(); return; }
     if (st.timestamp && (Date.now() - st.timestamp > 120000)) {
         limparEstadoVideo();
         return;
     }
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
         retryCount = 0;
         if (st.estadoMidia) estadoMidia = { ...st.estadoMidia };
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
             if (!isMobile) document.body.style.overflow = 'hidden';
         }
         atualizarTextoStatus('Reconectando vídeo...');
         setIndicadorConexao('reconectando');
         await new Promise((r) => setTimeout(r, isMobile ? 800 : 300));
         const constraints = isIOS
             ? { video: { facingMode: 'user' }, audio: true }
             : { video: true, audio: true };
         localStream = await navigator.mediaDevices.getUserMedia(constraints);
         if (estadoMidia.mudo) {
             const audioTrack = localStream.getAudioTracks()[0];
             if (audioTrack) audioTrack.enabled = false;
             btnMutar.textContent = '🎤 Ativar';
         }
         if (estadoMidia.cameraOff) {
             const videoTrack = localStream.getVideoTracks()[0];
             if (videoTrack) videoTrack.enabled = false;
             btnCamera.textContent = '📷 Ativar';
         }
         if (modoPip) {
             if (pipVideoLocal) {
                 pipVideoLocal.srcObject = localStream;
                 forcarPlay(pipVideoLocal);
             }
         } else {
             videoLocal.srcObject = localStream;
             videoLocal.style.display = 'block';
             forcarPlay(videoLocal);
         }
         criarPeerConnection();
         salvarEstadoVideo();
         escutarSalaChamada(salaAtual);
         iniciarHeartbeat();
         const novaOffer = await peerConnection.createOffer({ iceRestart: true });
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
         iniciarTimeoutReconexao();
     } catch (err) {
         console.error('Erro ao reconectar chamada após F5:', err);
         if (err.name === 'NotAllowedError') {
             atualizarTextoStatus('Permissão de câmera/microfone negada. Toque para permitir.');
             tocarSomErro();
         } else if (err.name === 'NotFoundError') {
             atualizarTextoStatus('Câmera/microfone não encontrado no dispositivo.');
             tocarSomErro();
         } else {
             atualizarTextoStatus('Falha ao reconectar. Tentando novamente...');
             setTimeout(() => reconectarChamadaAposReload(), 2000);
         }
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
     retryCount = 0;
     filaCandidatosRemotos = [];
     overlay.querySelector('#video-adversarios').style.display = 'none';
     atualizarTextoStatus(`Ligando para ${alvo.name}...`);
     setIndicadorConexao('reconectando');
     btnEncerrar.style.display = 'inline-block';
     try {
         const constraints = isIOS
             ? { video: { facingMode: 'user' }, audio: true }
             : { video: true, audio: true };
         localStream = await navigator.mediaDevices.getUserMedia(constraints);
         videoLocal.srcObject = localStream;
         videoLocal.style.display = 'block';
         forcarPlay(videoLocal);
     } catch (e) {
         console.error('Erro getUserMedia (iniciar):', e);
         tocarSomErro();
         if (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError') {
             atualizarTextoStatus('Permissão negada. Libere câmera/microfone nas configurações.');
         } else if (e.name === 'NotFoundError' || e.name === 'DevicesNotFoundError') {
             atualizarTextoStatus('Nenhuma câmera/microfone encontrado.');
         } else if (e.name === 'NotReadableError') {
             atualizarTextoStatus('Câmera em uso por outro aplicativo. Feche outros apps e tente novamente.');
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
     // 🔊 Inicia ringback (som de chamada saindo)
     tocarRingback();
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
         heartbeat: { [meuUser.id]: Date.now() },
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
                     vibrar([200, 100, 200]);
                     // 🔊 Inicia ringtone (som de chamada recebida)
                     tocarRingtone();
                     overlay.querySelector('#video-adversarios').style.display = 'none';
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
     // 🔊 Para ringtone e toca beep de atendar
     pararRingtone();
     tocarSomAtender();
     meuPapel = 'callee';
     ultimaRenegociacaoProcessada = null;
     ultimoAnswerProcessado = null;
     retryCount = 0;
     filaCandidatosRemotos = [];
     try {
         const constraints = isIOS
             ? { video: { facingMode: 'user' }, audio: true }
             : { video: true, audio: true };
         localStream = await navigator.mediaDevices.getUserMedia(constraints);
         videoLocal.srcObject = localStream;
         videoLocal.style.display = 'block';
         forcarPlay(videoLocal);
     } catch (e) {
         console.error('Erro getUserMedia (atender):', e);
         tocarSomErro();
         if (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError') {
             atualizarTextoStatus('Permissão negada. Libere câmera/microfone nas configurações.');
         } else if (e.name === 'NotFoundError') {
             atualizarTextoStatus('Nenhuma câmera/microfone encontrado.');
         } else if (e.name === 'NotReadableError') {
             atualizarTextoStatus('Câmera em uso por outro aplicativo.');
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
         heartbeat: { [meuUser.id]: Date.now() },
         status: 'ativa'
     });
     btnAtender.style.display = 'none';
     btnRecusar.style.display = 'none';
     overlay.querySelector('#video-adversarios').style.display = 'none';
     btnEncerrar.style.display = 'inline-block';
     btnMutar.style.display = 'inline-block';
     btnCamera.style.display = 'inline-block';
     atualizarTextoStatus('Chamada ativa');
     iniciarHeartbeat();
     salvarEstadoVideo();
     escutarSalaChamada(salaAtual);
 }
 // ==========================================================
 // RECUSAR / ENCERRAR
 // ==========================================================
 function recusarChamada() {
     if (!salaAtual) return;
     pararRingtone();
     tocarSomEncerrar();
     getFs().then((fs) => {
         fs.updateDoc(fs.doc(db, "chamadas", salaAtual), { status: 'recusada' }).catch(() => {});
     });
     encerrarChamada(true);
 }
 function encerrarChamada(remoto = false) {
     if (encerrando) return;
     encerrando = true;
     limparEstadoVideo();
     if (!remoto) tocarSomEncerrar();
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
     if (videoRemoto) videoRemoto.srcObject = null;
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
     filaCandidatosRemotos = [];
     ultimaRenegociacaoProcessada = null;
     ultimoAnswerProcessado = null;
     retryCount = 0;
     estadoMidia = { mudo: false, cameraOff: false };
     conexaoEstadoAtual = '';
     if (pipBox) pipBox.classList.remove('show');
     if (overlay) {
         overlay.querySelector('#video-adversarios').style.display = 'block';
         btnAtender.style.display = 'none';
         btnRecusar.style.display = 'none';
         btnEncerrar.style.display = 'none';
         btnMutar.style.display = 'none';
         btnCamera.style.display = 'none';
         setIndicadorConexao('');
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
         estadoMidia.mudo = !audioTrack.enabled;
         btnMutar.textContent = audioTrack.enabled ? '🎤 Mudo' : '🎤 Ativar';
         if (pipBadge) {
             pipBadge.textContent = audioTrack.enabled ? '📹' : '🔇';
         }
         salvarEstadoVideo();
     }
 }
 function toggleCamera() {
     if (!localStream) return;
     const videoTrack = localStream.getVideoTracks()[0];
     if (videoTrack) {
         videoTrack.enabled = !videoTrack.enabled;
         estadoMidia.cameraOff = !videoTrack.enabled;
         btnCamera.textContent = videoTrack.enabled ? '📷 Câmera' : '📷 Ativar';
         salvarEstadoVideo();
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