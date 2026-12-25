import os
import json
import time
import random
from collections import defaultdict
from http.server import HTTPServer, BaseHTTPRequestHandler
import firebase_admin
from firebase_admin import credentials, firestore, auth

# ================= CONEXÃO SEGURA COM O FIREBASE =================
chave_env = os.environ.get("FIREBASE_KEY")

if chave_env:
    # Quando rodar na nuvem (Render), lê a variável de ambiente
    cred_dict = json.loads(chave_env)
    cred = credentials.Certificate(cred_dict)
else:
    # Quando rodar no seu PC, procura 'chave-firebase.json' na mesma pasta do bot.py
    pasta_atual = os.path.dirname(os.path.abspath(__file__))
    caminho_chave = os.path.join(pasta_atual, "chave-firebase.json")
    cred = credentials.Certificate(caminho_chave)

firebase_admin.initialize_app(cred)
db = firestore.client()

# Marca o exato momento em que o bot ligou (evita responder mensagens antigas)
INICIO_BOT = int(time.time() * 1000)

# ================= CONFIGURAÇÕES DE MODERAÇÃO =================
PALAVRAS_PROIBIDAS = ["palavrao1", "palavrao2", "ofensa"]  # Coloque suas palavras aqui
LIMITE_SPAM = 5       # Máximo de mensagens permitidas...
JANELA_SPAM = 5       # ...dentro de 5 segundos
historico_mensagens = defaultdict(list)

# UID oficial do Administrador (mesmo das regras do Firestore)
UID_ADMIN_OFICIAL = "J7YAEyln6ENA8v5IqYjkshznFyj2"


# ================= FUNÇÕES AUXILIARES E DO BOT =================
def enviar_mensagem_bot(texto):
    """Envia uma mensagem no chat usando o identificador oficial do Bot."""
    db.collection("mensagens").add({
        "userId": "bot-python",
        "userName": "Bot",
        "userColor": "cadetblue",
        "isModerator": True,
        "content": texto,
        "timestamp": int(time.time() * 1000)
    })


# ✅ NOVO: Consulta o cargo real direto no banco de dados (impede falsificação via console)
def verificar_permissoes_reais(uid, nome_usuario):
    nome_limpo = nome_usuario.strip().lower()
    if uid == UID_ADMIN_OFICIAL or nome_limpo == "admin":
        return True, True  # (is_admin, eh_equipe)

    cargo_snap = db.collection("cargos").document(nome_limpo).get()
    if cargo_snap.exists:
        dados_cargo = cargo_snap.to_dict()
        is_adm = dados_cargo.get("isAdmin") is True
        is_mod = dados_cargo.get("isModerator") is True
        return is_adm, (is_adm or is_mod)

    return False, False


def banir_usuario(nome_usuario, motivo):
    """Adiciona o usuário na coleção 'banidos' do seu chat."""
    nome_limpo = nome_usuario.strip().lower()
    if nome_limpo in ("admin", "bot", "sistema"):
        return

    db.collection("banidos").document(nome_limpo).set({"banido": True})
    enviar_mensagem_bot(
        f"🚫 O usuário {nome_usuario.capitalize()} foi banido. Motivo: {motivo}."
    )


def desbanir_usuario(nome_usuario):
    """Remove o usuário da coleção 'banidos'."""
    nome_limpo = nome_usuario.strip().lower()
    db.collection("banidos").document(nome_limpo).delete()
    enviar_mensagem_bot(f"✅ O usuário {nome_usuario.capitalize()} foi desbanido.")


def excluir_usuario_definitivo(nome_usuario):
    """Exclui a conta do Firebase Auth e limpa todos os registros do usuário."""
    nome_limpo = nome_usuario.strip().lower()
    if nome_limpo == "admin":
        enviar_mensagem_bot("❌ Não é possível excluir a conta do Administrador.")
        return

    try:
        # 1. Busca o UID na coleção 'nomes_registrados'
        reg_ref = db.collection("nomes_registrados").document(nome_limpo)
        reg_snap = reg_ref.get()
        uid_alvo = reg_snap.to_dict().get("uid") if reg_snap.exists else None

        # 2. Se não achou em nomes_registrados, procura em usuarios_online
        if not uid_alvo:
            online_docs = db.collection("usuarios_online").where("name", "==", nome_limpo).stream()
            for d in online_docs:
                uid_alvo = d.id
                break

        if not uid_alvo:
            enviar_mensagem_bot(f"⚠️ Usuário '{nome_usuario}' não encontrado no banco de dados.")
            return

        # 3. Apaga a conta do Firebase Authentication
        auth.delete_user(uid_alvo)

        # 4. Limpa registros nas coleções do Firestore
        reg_ref.delete()
        db.collection("cargos").document(nome_limpo).delete()
        db.collection("banidos").document(nome_limpo).delete()
        db.collection("usuarios_online").document(uid_alvo).delete()

        enviar_mensagem_bot(f"🗑️ A conta de {nome_usuario.capitalize()} foi excluída permanentemente.")
    except Exception as e:
        enviar_mensagem_bot(f"❌ Erro ao excluir usuário: {e}")


# ✅ MODIFICADO: Limpeza rápida em lotes (batch)
def limpar_chat():
    """Apaga todas as mensagens da coleção 'mensagens' usando batch."""
    docs = list(db.collection("mensagens").stream())
    batch = db.batch()
    contador = 0

    for doc in docs:
        batch.delete(doc.reference)
        contador += 1
        if contador >= 450:
            batch.commit()
            batch = db.batch()
            contador = 0

    if contador > 0:
        batch.commit()

    enviar_mensagem_bot("🧹 O chat foi limpo pela moderação.")


def pegar_usuarios_online():
    """Busca quem está ativo na coleção 'usuarios_online' (últimos 60 segundos)."""
    agora = int(time.time() * 1000)
    docs = db.collection("usuarios_online").stream()
    online = []
    for doc in docs:
        dados = doc.to_dict()
        nome = dados.get("name")
        ultima_atv = dados.get("ultimaAtividade", 0)
        if nome and (agora - ultima_atv <= 60000):
            online.append(nome.capitalize())
    return online


# ================= PROCESSAMENTO DE MENSAGENS =================
def processar_mensagem(doc_snap):
    dados = doc_snap.to_dict()

    # Ignora mensagens antigas, avisos de sistema e mensagens do próprio Bot oficial
    if dados.get("timestamp", 0) < INICIO_BOT:
        return
    if dados.get("isSystem") or dados.get("userId") == "bot-python":
        return

    uid_remetente = dados.get("userId", "")
    autor = dados.get("userName", "Anônimo")

    # ✅ MODIFICADO: Blindagem definitiva que descobre e bane a conta real do impostor
    if autor.strip().lower() in ("bot", "sistema"):
        doc_snap.reference.delete()
        if uid_remetente:
            online_snap = db.collection("usuarios_online").document(uid_remetente).get()
            if online_snap.exists and online_snap.to_dict().get("name"):
                nome_real = online_snap.to_dict().get("name")
                banir_usuario(nome_real, "Tentativa de se passar pelo Bot/Sistema oficial")
        return

    texto = dados.get("content", "").strip()
    texto_minusculo = texto.lower()

    # ✅ MODIFICADO: Verifica permissões diretamente no Firestore
    is_admin, eh_equipe = verificar_permissoes_reais(uid_remetente, autor)

    # 1. MODERAÇÃO AUTOMÁTICA (apenas para usuários comuns)
    if not eh_equipe:
        # Anti-Spam
        agora = time.time()
        historico_mensagens[autor] = [
            t for t in historico_mensagens[autor] if agora - t < JANELA_SPAM
        ]
        historico_mensagens[autor].append(agora)

        if len(historico_mensagens[autor]) > LIMITE_SPAM:
            doc_snap.reference.delete()
            banir_usuario(autor, "Spam excessivo no chat")
            return

        # Filtro de Palavrões
        if any(palavra in texto_minusculo for palavra in PALAVRAS_PROIBIDAS):
            doc_snap.reference.delete()
            enviar_mensagem_bot(
                f"⚠️ {autor.capitalize()}, sua mensagem foi removida por conter linguagem imprópria."
            )
            return

    # 2. COMANDOS PÚBLICOS (Todos podem usar)
    if texto_minusculo == "!ajuda":
        msg = "🤖 Comandos: !ajuda | !online | !dado"
        if eh_equipe:
            msg += " || 🛡️ Equipe: !sorteio | !aviso <msg> | !banir <nome> | !desbanir <nome> | !limpar"
        if is_admin:
            msg += " | !excluir <nome>"
        enviar_mensagem_bot(msg)

    elif texto_minusculo == "!online":
        usuarios = pegar_usuarios_online()
        lista = ", ".join(usuarios) if usuarios else "Ninguém"
        enviar_mensagem_bot(f"🟢 Online agora ({len(usuarios)}): {lista}")

    elif texto_minusculo == "!dado":
        numero = random.randint(1, 6)
        enviar_mensagem_bot(f"🎲 {autor.capitalize()} rolou o dado e tirou: {numero}")

    # 3. COMANDOS EXCLUSIVOS DA EQUIPE (Admin e Moderadores)
    elif texto_minusculo == "!sorteio":
        if not eh_equipe:
            enviar_mensagem_bot(f"🔒 {autor.capitalize()}, apenas Admin ou Moderadores podem iniciar sorteios.")
            return
        usuarios = pegar_usuarios_online()
        if usuarios:
            vencedor = random.choice(usuarios)
            enviar_mensagem_bot(f"🎉 O sorteado entre os usuários online foi: {vencedor}!")
        else:
            enviar_mensagem_bot("❌ Não há usuários online suficientes para o sorteio.")

    elif texto_minusculo.startswith("!aviso "):
        if not eh_equipe:
            enviar_mensagem_bot(f"🔒 {autor.capitalize()}, você não tem permissão para enviar avisos.")
            return
        mensagem_aviso = texto[7:].strip()
        if mensagem_aviso:
            doc_snap.reference.delete()
            enviar_mensagem_bot(f"📢 AVISO: {mensagem_aviso}")

    elif texto_minusculo.startswith("!banir "):
        if not eh_equipe:
            enviar_mensagem_bot(f"🔒 {autor.capitalize()}, você não tem permissão para banir.")
            return
        alvo = texto[7:].strip()
        if alvo:
            banir_usuario(alvo, f"Banido por {autor.capitalize()}")

    elif texto_minusculo.startswith("!desbanir "):
        if not eh_equipe:
            enviar_mensagem_bot(f"🔒 {autor.capitalize()}, você não tem permissão para desbanir.")
            return
        alvo = texto[10:].strip()
        if alvo:
            desbanir_usuario(alvo)

    elif texto_minusculo == "!limpar":
        if not eh_equipe:
            enviar_mensagem_bot(f"🔒 {autor.capitalize()}, apenas Admin ou Moderadores podem limpar o chat.")
            return
        limpar_chat()

    # 4. COMANDO EXCLUSIVO DO ADMIN
    elif texto_minusculo.startswith("!excluir "):
        if not is_admin:
            enviar_mensagem_bot(f"🔒 {autor.capitalize()}, apenas o Administrador pode excluir contas.")
            return
        alvo = texto[9:].strip()
        if alvo:
            excluir_usuario_definitivo(alvo)


# ================= OUVINTE EM TEMPO REAL =================
def on_snapshot(col_snapshot, changes, read_time):
    for change in changes:
        if change.type.name == "ADDED":
            processar_mensagem(change.document)


print("🤖 Bot conectado ao Firebase e monitorando o chat...")
query_watch = db.collection("mensagens").where("timestamp", ">=", INICIO_BOT).on_snapshot(on_snapshot)


# ================= SERVIDOR PARA MANTER ONLINE NA NUVEM =================
class HealthCheck(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"Bot online!")

    def log_message(self, format, *args):
        pass  # Evita poluir o console com logs de verificação


porta = int(os.environ.get("PORT", 10000))
print(f"🌐 Servidor web ativo na porta {porta}")
servidor = HTTPServer(("0.0.0.0", porta), HealthCheck)
servidor.serve_forever()
