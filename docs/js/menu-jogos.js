// ============================================================
// MENU UNIFICADO DE JOGOS (🎮)
// ============================================================
(() => {
    const injetarEstilosMenuJogos = () => {
        if (document.getElementById("menu-jogos-styles")) return;
        const style = document.createElement("style");
        style.id = "menu-jogos-styles";
        style.textContent = `
            #btn-open-damas, #btn-open-velha {
                display: none !important;
            }

            /* ================= BOTÃO 🎮 REDONDO (IDÊNTICO AOS DEMAIS) ================= */
            #btn-open-games-menu {
                width: 36px !important;
                height: 36px !important;
                min-height: 36px !important;
                padding: 0 !important;
                margin: 0 !important;
                border-radius: 50% !important;
                font-size: 1.1rem !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                flex-shrink: 0 !important;
                cursor: pointer !important;
                border-width: 1px !important;
                border-style: solid !important;
                transition: transform 0.2s, background-color 0.3s, border-color 0.3s !important;
            }

            #btn-open-games-menu:hover {
                transform: scale(1.05);
            }

            /* Tema Escuro */
            body:not(.light-theme):not(.blue-theme):not(.pink-theme):not(.green-theme) .chat__header #btn-open-games-menu {
                background-color: #333 !important;
                color: #f2f2f2 !important;
                border-color: #555 !important;
                filter: drop-shadow(0px 0px 4px rgba(255, 255, 255, 0.8)) !important;
                text-shadow: 0 0 3px rgba(255, 255, 255, 0.9), 0 0 6px rgba(255, 255, 255, 0.6) !important;
            }
            body:not(.light-theme):not(.blue-theme):not(.pink-theme):not(.green-theme) .chat__header #btn-open-games-menu:hover {
                background-color: #444 !important;
                border-color: #555 !important;
            }

            /* Temas Claro e Coloridos */
            body.light-theme .chat__header #btn-open-games-menu,
            body.blue-theme .chat__header #btn-open-games-menu,
            body.pink-theme .chat__header #btn-open-games-menu,
            body.green-theme .chat__header #btn-open-games-menu {
                background-color: #ffffff !important;
                filter: drop-shadow(0px 0px 4px rgba(0, 0, 0, 0.4)) !important;
                text-shadow: 0 0 2px rgba(0, 0, 0, 0.75), 0 0 4px rgba(0, 0, 0, 0.45) !important;
            }

            body.light-theme .chat__header #btn-open-games-menu { border-color: #ccd0d5 !important; color: #1c1e21 !important; }
            body.light-theme .chat__header #btn-open-games-menu:hover { background-color: #e4e6eb !important; }

            body.blue-theme .chat__header #btn-open-games-menu { border-color: #b3d1ff !important; color: #0d6efd !important; }
            body.blue-theme .chat__header #btn-open-games-menu:hover { background-color: #f0f5ff !important; }

            body.pink-theme .chat__header #btn-open-games-menu { border-color: #ffb3c6 !important; color: #ff477e !important; }
            body.pink-theme .chat__header #btn-open-games-menu:hover { background-color: #fff0f3 !important; }

            body.green-theme .chat__header #btn-open-games-menu { border-color: #a3e4c4 !important; color: #2ecc71 !important; }
            body.green-theme .chat__header #btn-open-games-menu:hover { background-color: #e8f8f0 !important; }

            @media (max-width: 600px) {
                #btn-open-games-menu {
                    width: 32px !important;
                    height: 32px !important;
                    min-height: 32px !important;
                    font-size: 1rem !important;
                }
            }

            /* ================= MENU FLUTUANTE DE JOGOS ================= */
            .games-dropdown {
                position: fixed;
                min-width: 215px;
                background: #1e1e1e;
                color: #f2f2f2;
                border: 1px solid #3a3a3a;
                border-radius: 12px;
                padding: 8px;
                box-shadow: 0 12px 32px rgba(0, 0, 0, 0.65);
                z-index: 9995;
                display: none;
                flex-direction: column;
                gap: 6px;
                animation: gamesMenuFade 0.16s ease-out;
            }
            .games-dropdown.show {
                display: flex;
            }
            @keyframes gamesMenuFade {
                from { opacity: 0; transform: translateY(-6px) scale(0.97); }
                to   { opacity: 1; transform: translateY(0) scale(1); }
            }
            .games-dropdown-header {
                font-size: 0.72rem;
                font-weight: 700;
                text-transform: uppercase;
                letter-spacing: 0.05em;
                color: #888;
                padding: 2px 8px 4px;
            }
            .games-dropdown-item {
                display: flex;
                align-items: center;
                gap: 10px;
                width: 100%;
                padding: 9px 10px;
                border: none;
                border-radius: 8px;
                background: #282828;
                color: inherit;
                cursor: pointer;
                text-align: left;
                transition: background 0.18s ease, transform 0.12s ease;
            }
            .games-dropdown-item:hover {
                background: cadetblue;
                color: #fff;
                transform: translateX(2px);
            }
            .games-dropdown-item:active {
                transform: scale(0.98);
            }
            .games-dropdown-icon {
                font-size: 1.3rem;
                width: 32px;
                height: 32px;
                border-radius: 8px;
                background: rgba(255, 255, 255, 0.08);
                display: flex;
                align-items: center;
                justify-content: center;
                flex-shrink: 0;
            }
            .games-dropdown-info {
                display: flex;
                flex-direction: column;
            }
            .games-dropdown-title {
                font-size: 0.86rem;
                font-weight: 700;
                line-height: 1.2;
            }
            .games-dropdown-sub {
                font-size: 0.72rem;
                opacity: 0.75;
            }

            /* Adaptação do menu aos temas */
            body.light-theme .games-dropdown { background: #ffffff; color: #1c1e21; border-color: #ccd0d5; }
            body.light-theme .games-dropdown-item { background: #f0f2f5; }
            body.light-theme .games-dropdown-item:hover { background: cadetblue; color: #fff; }

            body.blue-theme .games-dropdown { background: #e6f0ff; color: #0f2a4a; border-color: #b3d1ff; }
            body.blue-theme .games-dropdown-item { background: #d0e2ff; }
            body.blue-theme .games-dropdown-item:hover { background: #0d6efd; color: #fff; }

            body.pink-theme .games-dropdown { background: #fff0f3; color: #4a0e17; border-color: #ffb3c6; }
            body.pink-theme .games-dropdown-item { background: #ffe0e6; }
            body.pink-theme .games-dropdown-item:hover { background: #ff477e; color: #fff; }

            body.green-theme .games-dropdown { background: #e8f8f0; color: #0a2e14; border-color: #a3e4c4; }
            body.green-theme .games-dropdown-item { background: #d1f2e0; }
            body.green-theme .games-dropdown-item:hover { background: #2ecc71; color: #fff; }
        `;
        document.head.appendChild(style);
    };

    const criarMenuJogos = () => {
        injetarEstilosMenuJogos();

        const scroll = document.querySelector(".chat__header-scroll");
        if (!scroll || document.getElementById("btn-open-games-menu")) return;

        // Botão único 🎮
        const btnMenu = document.createElement("button");
        btnMenu.id = "btn-open-games-menu";
        btnMenu.type = "button";
        btnMenu.className = "btn-edit-name btn-game";
        btnMenu.textContent = "🎮";
        btnMenu.title = "Jogos";
        btnMenu.setAttribute("aria-label", "Abrir menu de jogos");

        // Insere logo após o botão de chamada de vídeo (ou no início da barra)
        const btnVideo = document.getElementById("btn-open-video");
        if (btnVideo && btnVideo.parentNode === scroll) {
            btnVideo.insertAdjacentElement("afterend", btnMenu);
        } else {
            scroll.insertBefore(btnMenu, scroll.firstChild);
        }

        // Menu flutuante
        const dropdown = document.createElement("div");
        dropdown.id = "games-dropdown";
        dropdown.className = "games-dropdown";
        dropdown.setAttribute("role", "menu");
        dropdown.innerHTML = `
            <div class="games-dropdown-header">Salão de Jogos</div>
            <button type="button" class="games-dropdown-item" data-game="damas" role="menuitem">
                <span class="games-dropdown-icon">♟️</span>
                <div class="games-dropdown-info">
                    <span class="games-dropdown-title">Damas Ao Vivo</span>
                    <span class="games-dropdown-sub">Partida multiplayer</span>
                </div>
            </button>
            <button type="button" class="games-dropdown-item" data-game="velha" role="menuitem">
                <span class="games-dropdown-icon">#</span>
                <div class="games-dropdown-info">
                    <span class="games-dropdown-title">Jogo da Velha</span>
                    <span class="games-dropdown-sub">Online ou vs CPU</span>
                </div>
            </button>
        `;
        document.body.appendChild(dropdown);

        const fecharDropdown = () => dropdown.classList.remove("show");

        btnMenu.addEventListener("click", (e) => {
            e.stopPropagation();
            const aberto = dropdown.classList.contains("show");
            if (aberto) {
                fecharDropdown();
                return;
            }
            const rect = btnMenu.getBoundingClientRect();
            dropdown.classList.add("show");
            const menuWidth = dropdown.offsetWidth || 215;
            const left = Math.min(Math.max(8, rect.left), window.innerWidth - menuWidth - 8);
            dropdown.style.left = `${left}px`;
            dropdown.style.top = `${rect.bottom + 6}px`;
        });

        dropdown.querySelectorAll(".games-dropdown-item").forEach((item) => {
            item.addEventListener("click", (e) => {
                e.stopPropagation();
                const jogo = item.dataset.game;
                fecharDropdown();

                if (jogo === "damas") {
                    const btnDamasReal = document.getElementById("btn-open-damas");
                    if (btnDamasReal) btnDamasReal.click();
                } else if (jogo === "velha") {
                    if (window.JogoVelha && typeof window.JogoVelha.abrir === "function") {
                        window.JogoVelha.abrir();
                    }
                }
            });
        });

        document.addEventListener("click", fecharDropdown);
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape") fecharDropdown();
        });
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", criarMenuJogos);
    } else {
        criarMenuJogos();
    }
})();
