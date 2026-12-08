const {
  Client,
  GatewayIntentBits,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  EmbedBuilder,
  AttachmentBuilder,
  REST,
  Routes,
  SlashCommandBuilder
} = require('discord.js');

const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ============================================================
// RD4X HUB — BOT + TICKETS + WHITELIST/HWID + API ROBLOX
// ============================================================

const app = express();

const port =
  process.env.SERVER_PORT ||
  process.env.PORT ||
  3000;

app.use(
  express.json({
    limit: '1mb'
  })
);

// ============================================================
// ARQUIVOS / BANCO
// ============================================================

const DATA_DIR = path.join(__dirname, 'data');
const TRANSCRIPT_DIR = path.join(DATA_DIR, 'transcripts');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(TRANSCRIPT_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

const DB_FILE = path.join(DATA_DIR, 'rd4x-data.json');

// ============================================================
// CONFIGURAÇÕES
// ============================================================

const ID_DONO = process.env.ID_DONO || '1549272865260441631';
const ID_CARGO_ADMIN = process.env.ID_CARGO_ADMIN || '1549273436705259570';
const ID_CARGO_CLIENTE = process.env.ID_CARGO_CLIENTE || '1549273666951577691';
const CHAVE_PIX = process.env.CHAVE_PIX || '85777075550';

const ID_CANAL_LOGS = process.env.ID_CANAL_LOGS || '1549274555175018587';
const ID_CANAL_LOGS_ARCLO = process.env.ID_CANAL_LOGS_ARCLO || '1567550201789546639';
const ID_CANAL_AVALIACOES = process.env.ID_CANAL_AVALIACOES || '1549458044331757660';
const ID_CANAL_GERAR = process.env.ID_CANAL_GERAR || '1566184054670360617';

const GUILD_ID = process.env.GUILD_ID || '';
const DISCORD_CLIENT_ID = process.env.DISCORD_CLIENT_ID || '';
const API_SECRET_KEY = process.env.API_SECRET_KEY || process.env.WORKER_API_KEY || '';
const CREATOR_ROBLOX_ID = 4200878493;

// ============================================================
// SISTEMA DE LOGS ESTRUTURADOS (CONSOLE + ARQUIVO + DISCORD)
// ============================================================

let client = null;

function formatarTimestampLog() {
  return new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

function logConsole(categoria, mensagem, dados = null) {
  const prefixo = `[${formatarTimestampLog()}] [${categoria}]`;
  if (dados !== null && dados !== undefined) {
    console.log(`${prefixo} ${mensagem}`, dados);
  } else {
    console.log(`${prefixo} ${mensagem}`);
  }
}

function logErro(categoria, mensagem, erro = null) {
  const prefixo = `[${formatarTimestampLog()}] [ERRO:${categoria}]`;
  if (erro) {
    console.error(`${prefixo} ${mensagem}`, erro?.stack || erro?.message || erro);
  } else {
    console.error(`${prefixo} ${mensagem}`);
  }
}

async function enviarLogDiscord({
  titulo,
  descricao = '',
  cor = 0xff0033,
  campos = [],
  thumbnail = null,
  footer = 'RD4X Hub • Sistema de Logs'
}) {
  if (!ID_CANAL_LOGS || !client?.isReady()) return;

  try {
    const guild = await getGuild();
    const canal =
      client.channels.cache.get(ID_CANAL_LOGS) ||
      (guild ? await guild.channels.fetch(ID_CANAL_LOGS).catch(() => null) : null);

    if (!canal || typeof canal.send !== 'function') return;

    const embed = new EmbedBuilder()
      .setTitle(titulo)
      .setColor(cor)
      .setFooter({ text: footer })
      .setTimestamp();

    if (descricao) embed.setDescription(descricao);
    if (Array.isArray(campos) && campos.length > 0) embed.addFields(campos);
    if (thumbnail) embed.setThumbnail(thumbnail);

    await canal.send({ embeds: [embed] }).catch(() => {});
  } catch (err) {
    logErro('DISCORD_LOG', 'Falha ao enviar embed de log no Discord:', err);
  }
}

// ============================================================
// BANCO PADRÃO
// ============================================================

const DEFAULT_DB = {
  version: 3,
  manutencao: false,
  motivoManutencao: '',
  totalExecucoesGlobais: 0,
  historicoVendas: [],
  usuariosLiberados: {},
  blacklist: [],
  tickets: {},
  cooldownTickets: {},
  auditoria: [],
  incidentes: [],
  releaseWindow: [],
  productKeys: {}
};

// ============================================================
// BANCO DE DADOS LOCAL
// ============================================================

function loadDB() {
  try {
    if (!fs.existsSync(DB_FILE)) {
      logConsole('DB', 'Banco não encontrado. Criando estrutura padrão.');
      return structuredClone(DEFAULT_DB);
    }

    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    logConsole('DB', 'Banco de dados carregado com sucesso.');
    return {
      ...structuredClone(DEFAULT_DB),
      ...parsed
    };
  } catch (err) {
    logErro('DB', 'Falha ao ler banco local:', err);
    return structuredClone(DEFAULT_DB);
  }
}

let db = loadDB();
let saveTimer = null;

function saveDB(immediate = false) {
  if (saveTimer) {
    clearTimeout(saveTimer);
  }

  const write = () => {
    const tmp = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
    fs.renameSync(tmp, DB_FILE);
  };

  if (immediate) {
    write();
    return;
  }

  saveTimer = setTimeout(() => {
    try {
      write();
    } catch (e) {
      logErro('DB', 'Erro ao salvar banco:', e);
    }
  }, 250);
}

// ============================================================
// LIMPEZA AUTOMÁTICA DE PRODUCT KEYS
// ============================================================

setInterval(() => {
  try {
    if (!db.productKeys || typeof db.productKeys !== 'object') return;

    const agora = Date.now();
    let alterou = false;
    let removidas = 0;

    for (const [hash, dados] of Object.entries(db.productKeys)) {
      if (!dados || typeof dados !== 'object') {
        delete db.productKeys[hash];
        alterou = true;
        removidas++;
        continue;
      }

      const expirouSemResgate =
        !dados.redeemedAt &&
        dados.expiresAt &&
        dados.expiresAt !== 'perm' &&
        Number(dados.expiresAt) < agora;

      const expirouSessao =
        dados.redeemedAt &&
        dados.sessionExpiresAt &&
        Number(dados.sessionExpiresAt) < agora;

      if (expirouSemResgate || expirouSessao) {
        delete db.productKeys[hash];
        alterou = true;
        removidas++;
      }
    }

    if (alterou) {
      saveDB();
      logConsole('KEYS', `Limpeza automática removeu ${removidas} key(s) expirada(s).`);
    }
  } catch (error) {
    logErro('KEY_CLEANUP', 'Erro na limpeza automática de keys:', error);
  }
}, 60 * 1000);

// ============================================================
// MAPAS / ESTRUTURAS EM MEMÓRIA
// ============================================================

const usuariosLiberados = new Map(Object.entries(db.usuariosLiberados || {}));
const historicoVendas = db.historicoVendas || [];
const blacklist = new Set(db.blacklist || []);
const ticketsAtivos = new Map(Object.entries(db.tickets || {}));
const cooldownTickets = new Map(Object.entries(db.cooldownTickets || {}));

let totalExecucoesGlobais = db.totalExecucoesGlobais || 0;
let modoManutencao = Boolean(db.manutencao);
let motivoManutencao = db.motivoManutencao || 'Sistema em manutenção temporária.';

// ============================================================
// SINCRONIZAÇÃO
// ============================================================

function syncDB() {
  db.usuariosLiberados = Object.fromEntries(usuariosLiberados);
  db.tickets = Object.fromEntries(ticketsAtivos);
  db.cooldownTickets = Object.fromEntries(cooldownTickets);
  db.blacklist = [...blacklist];
  db.totalExecucoesGlobais = totalExecucoesGlobais;
  db.manutencao = modoManutencao;
  db.motivoManutencao = motivoManutencao;
  saveDB();
}

// ============================================================
// AUDITORIA E INCIDENTES
// ============================================================

function audit(actor, action, target = '', details = {}) {
  db.auditoria.push({
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    actor,
    action,
    target,
    details
  });

  if (db.auditoria.length > 5000) {
    db.auditoria.splice(0, db.auditoria.length - 5000);
  }

  logConsole('AUDIT', `${actor} -> ${action} (${target})`, details);
  saveDB();
}

function incident(type, severity, details = {}) {
  db.incidentes.push({
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    type,
    severity,
    status: 'open',
    details
  });

  if (db.incidentes.length > 1000) {
    db.incidentes.splice(0, db.incidentes.length - 1000);
  }

  logErro('INCIDENT', `[${severity.toUpperCase()}] ${type}`, details);
  saveDB();
}

// ============================================================
// PERMISSÕES
// ============================================================

function isAdmin(member, userId) {
  return (
    userId === ID_DONO ||
    Boolean(member?.roles?.cache?.has(ID_CARGO_ADMIN))
  );
}

function isOwner(userId) {
  return userId === ID_DONO;
}

// ============================================================
// KEY DE PRODUTO — GERAÇÃO E HASH
// ============================================================

function generateProductKey() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let raw = '';

  for (let i = 0; i < 12; i++) {
    raw += chars[crypto.randomInt(0, chars.length)];
  }

  return `RD4X-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

function hashProductKey(key) {
  return crypto
    .createHash('sha256')
    .update(String(key || '').trim().toUpperCase())
    .digest('hex');
}

// ============================================================
// HELPERS DISCORD / SERVIDOR
// ============================================================

async function getGuild() {
  if (!client) return null;

  if (GUILD_ID) {
    return (
      client.guilds.cache.get(GUILD_ID) ||
      (await client.guilds.fetch(GUILD_ID).catch(() => null))
    );
  }

  return client.guilds.cache.first() || null;
}

function formatarDuracaoMs(ms) {
  if (ms <= 0) return 'Expirado';
  const totalSeg = Math.floor(ms / 1000);
  const dias = Math.floor(totalSeg / 86400);
  const horas = Math.floor((totalSeg % 86400) / 3600);
  const minutos = Math.floor((totalSeg % 3600) / 60);

  if (dias > 0) return `${dias}d ${horas}h ${minutos}m`;
  if (horas > 0) return `${horas}h ${minutos}m`;
  return `${minutos}m`;
}

// ============================================================
// SEGURANÇA HWID + LOG DETALHADO
// ============================================================

async function notificarSuspeitaHWID(nick, hwidTentativa, hwidRegistrado, ip = 'Oculto') {
  incident('hwid_mismatch', 'high', { nick, hwidTentativa, hwidRegistrado });

  await enviarLogDiscord({
    titulo: '🚨 Alerta de Segurança — HWID Incompatível',
    descricao: 'Tentativa de uso do painel em outro aparelho foi bloqueada automaticamente.',
    cor: 0xff0000,
    campos: [
      { name: '👤 Nick Roblox', value: `\`${nick}\``, inline: true },
      { name: '🌐 Origem/IP', value: `\`${ip}\``, inline: true },
      { name: '🔒 HWID Registrado', value: `\`${hwidRegistrado}\``, inline: false },
      { name: '⚠️ HWID da Tentativa', value: `\`${hwidTentativa}\``, inline: false }
    ]
  });
}

// ============================================================
// AUTENTICAÇÃO DE ROTAS PROTEGIDAS (WORKER / API EXTERNA)
// ============================================================

function apiKeyAuth(req, res, next) {
  if (!API_SECRET_KEY) {
    return next();
  }

  const authorization = String(req.get('authorization') || '').trim();
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  const receivedKey = match ? String(match[1] || '').trim() : '';

  if (!receivedKey || receivedKey !== String(API_SECRET_KEY).trim()) {
    logErro('API_AUTH', `Acesso não autorizado em ${req.originalUrl} (IP: ${req.ip})`);
    return res.status(401).json({
      success: false,
      error: 'Não autorizado'
    });
  }

  next();
}

// Middleware global de log de requisições HTTP
app.use((req, res, next) => {
  const inicio = Date.now();
  res.on('finish', () => {
    const duracao = Date.now() - inicio;
    if (req.path !== '/api/v2/sync') {
      logConsole('HTTP', `${req.method} ${req.path} -> ${res.statusCode} (${duracao}ms)`);
    }
  });
  next();
});

// ============================================================
// ROTAS DA API ROBLOX
// ============================================================

app.get('/', (req, res) => {
  res.json({
    online: true,
    service: 'RD4X Hub API',
    manutencao: modoManutencao,
    uptimeSeconds: Math.floor(process.uptime())
  });
});

app.get('/api/v2/status-sistema', (req, res) => {
  res.json({
    success: true,
    manutencao: modoManutencao,
    motivo: modoManutencao ? motivoManutencao : null,
    clientesAtivos: usuariosLiberados.size,
    totalExecucoes: totalExecucoesGlobais
  });
});

app.get('/api/v2/whitelist', async (req, res) => {
  const nickRoblox = String(req.query.nick || req.query.userid || '').trim();
  const hwidCliente = String(
    req.query.hwid || req.headers['x-hwid'] || 'HWID_NAO_ENVIADO'
  ).trim();

  if (modoManutencao && nickRoblox !== ID_DONO && Number(nickRoblox) !== CREATOR_ROBLOX_ID) {
    return res.json({
      success: false,
      whitelisted: false,
      maintenance: true,
      message: motivoManutencao
    });
  }

  if (!nickRoblox) {
    return res.json({
      success: false,
      whitelisted: false,
      message: 'Nick ausente'
    });
  }

  if (blacklist.has(nickRoblox) || blacklist.has(nickRoblox.toLowerCase())) {
    logConsole('WHITELIST', `Bloqueado por blacklist: ${nickRoblox}`);
    await enviarLogDiscord({
      titulo: '⛔ Tentativa de Acesso — Blacklist',
      cor: 0x111111,
      campos: [
        { name: '👤 Nick/ID', value: `\`${nickRoblox}\``, inline: true },
        { name: '💻 HWID', value: `\`${hwidCliente}\``, inline: true }
      ]
    });

    return res.json({
      success: false,
      whitelisted: false,
      blacklisted: true,
      message: 'Usuário na blacklist.'
    });
  }

  if (nickRoblox === ID_DONO || Number(nickRoblox) === CREATOR_ROBLOX_ID) {
    return res.json({
      success: true,
      whitelisted: true,
      role: 'Dono',
      plano: 'VIP',
      plan: 'VIP',
      tier: 'VIP'
    });
  }

  if (usuariosLiberados.has(nickRoblox)) {
    const dados = usuariosLiberados.get(nickRoblox);
    const expiraEm = typeof dados === 'object' ? dados.expiraEm : dados;

    if (expiraEm !== 'perm' && Date.now() > Number(expiraEm)) {
      usuariosLiberados.delete(nickRoblox);
      audit('ROBLOX_API', 'whitelist_expired_on_check', nickRoblox);
      syncDB();

      await enviarLogDiscord({
        titulo: '⌛ Acesso Expirado Detectado',
        description: `O acesso VIP de **${nickRoblox}** expirou durante a verificação.`,
        cor: 0xffaa00
      });

      return res.json({
        success: false,
        whitelisted: false,
        message: 'Expirado'
      });
    }

    if (dados.hwid && dados.hwid !== 'LIVRE') {
      if (dados.hwid !== hwidCliente) {
        await notificarSuspeitaHWID(nickRoblox, hwidCliente, dados.hwid, req.ip);

        return res.json({
          success: false,
          whitelisted: false,
          message: 'HWID incompativel. Uso em outro aparelho detectado!'
        });
      }
    } else {
      dados.hwid = hwidCliente;
      dados.hwidBoundAt = new Date().toISOString();
      usuariosLiberados.set(nickRoblox, dados);
      audit('ROBLOX_API', 'hwid_bound', nickRoblox, { hwid: hwidCliente });
      syncDB();

      await enviarLogDiscord({
        titulo: '🔗 Novo HWID Vinculado',
        cor: 0x3498db,
        campos: [
          { name: '👤 Jogador', value: `\`${nickRoblox}\``, inline: true },
          { name: '💻 HWID', value: `\`${hwidCliente}\``, inline: false }
        ]
      });
    }

    return res.json({
      success: true,
      whitelisted: true,
      plano: 'VIP',
      plan: 'VIP',
      tier: 'VIP'
    });
  }

  return res.json({
    success: false,
    whitelisted: false
  });
});

// ============================================================
// EXECUÇÕES DO HUB
// ============================================================

app.post('/api/v2/execucoes', async (req, res) => {
  const { nick, userId, jogo, placeId, plano } = req.body || {};

  totalExecucoesGlobais++;
  syncDB();

  logConsole('EXECUCAO', `Jogador: ${nick || 'Desconhecido'} | Jogo: ${jogo || 'Geral'} | Total: ${totalExecucoesGlobais}`);

  await enviarLogDiscord({
    titulo: '🎮 RD4X Hub — Executado no Roblox',
    cor: 0x00ff88,
    campos: [
      { name: '👤 Jogador', value: `\`${nick || 'Desconhecido'}\``, inline: true },
      { name: '🆔 UserID', value: `\`${userId || 'N/A'}\``, inline: true },
      { name: '💎 Plano', value: `\`${plano || 'Auto'}\``, inline: true },
      { name: '🕹️ Jogo', value: `\`${jogo || 'Blox Fruits / Geral'}\``, inline: true },
      { name: '📍 PlaceID', value: `\`${placeId || 'N/A'}\``, inline: true },
      { name: '📊 Execução #', value: `\`${totalExecucoesGlobais}\``, inline: true }
    ]
  });

  res.json({
    success: true,
    logged: true,
    totalExecucoes: totalExecucoesGlobais
  });
});

// ============================================================
// KEY DE PRODUTO — VALIDAÇÃO (WORKER / SITE)
// ============================================================

app.post('/api/v2/keys/validate', apiKeyAuth, async (req, res) => {
  try {
    const { key, hwid, discordId } = req.body || {};

    if (!key) {
      return res.json({ success: true, valid: false, reason: 'key_ausente' });
    }

    if (!discordId) {
      return res.json({ success: true, valid: false, reason: 'discordid_ausente' });
    }

    const keyHash = hashProductKey(key);

    if (!db.productKeys || typeof db.productKeys !== 'object') {
      db.productKeys = {};
    }

    const dados = db.productKeys[keyHash];

    if (!dados) {
      logConsole('KEYS', `Tentativa com key inválida pelo Discord ID: ${discordId}`);
      return res.json({ success: true, valid: false, reason: 'key_invalida' });
    }

    if (String(dados.discordId) !== String(discordId)) {
      logErro('KEYS', `Key de outro usuário usada! Dono: ${dados.discordId} | Tentativa: ${discordId}`);
      await enviarLogDiscord({
        titulo: '🚨 Tentativa de Uso de Key Alheia',
        cor: 0xff0000,
        campos: [
          { name: '👤 Dono da Key', value: `<@${dados.discordId}> (\`${dados.discordId}\`)`, inline: true },
          { name: '⚠️ Quem Tentou', value: `<@${discordId}> (\`${discordId}\`)`, inline: true }
        ]
      });
      return res.json({ success: true, valid: false, reason: 'key_de_outro_usuario' });
    }

    if (dados.status !== 'active') {
      return res.json({ success: true, valid: false, reason: 'key_inativa' });
    }

    const agora = Date.now();
    const hwidCliente = hwid ? String(hwid) : null;

    if (!dados.redeemedAt) {
      if (
        dados.expiresAt &&
        dados.expiresAt !== 'perm' &&
        Number(dados.expiresAt) < agora
      ) {
        delete db.productKeys[keyHash];
        saveDB();
        return res.json({ success: true, valid: false, reason: 'key_nao_resgatada' });
      }

      dados.redeemedAt = agora;
      dados.sessionExpiresAt = agora + 2 * 60 * 60 * 1000;

      if (hwidCliente) {
        dados.hwid = hwidCliente;
      }

      saveDB();
      audit(discordId, 'product_key_redeemed', discordId, {
        username: dados.username || null,
        hwid: dados.hwid || null
      });

      await enviarLogDiscord({
        titulo: '🔑 Key Resgatada com Sucesso',
        cor: 0x00ff88,
        campos: [
          { name: '👤 Usuário', value: `<@${discordId}> (${dados.username || discordId})`, inline: true },
          { name: '⏳ Sessão', value: '`2 horas`', inline: true },
          { name: '💻 HWID', value: `\`${dados.hwid || 'Não enviado'}\``, inline: false }
        ]
      });

      return res.json({
        success: true,
        valid: true,
        justRedeemed: true,
        data: {
          discordId: dados.discordId,
          username: dados.username || null,
          createdAt: dados.createdAt || null,
          redeemedAt: dados.redeemedAt,
          sessionExpiresAt: dados.sessionExpiresAt,
          sessionRemainingSeconds: Math.max(
            0,
            Math.floor((dados.sessionExpiresAt - agora) / 1000)
          ),
          status: dados.status,
          hwid: dados.hwid || null
        }
      });
    }

    if (dados.sessionExpiresAt && Number(dados.sessionExpiresAt) < agora) {
      delete db.productKeys[keyHash];
      saveDB();
      return res.json({ success: true, valid: false, reason: 'sessao_expirada' });
    }

    if (dados.hwid && hwidCliente && dados.hwid !== hwidCliente) {
      await enviarLogDiscord({
        titulo: '⚠️ HWID Divergente em Key Ativa',
        cor: 0xffaa00,
        campos: [
          { name: '👤 Usuário', value: `<@${discordId}>`, inline: true },
          { name: '🔒 HWID Salvo', value: `\`${dados.hwid}\``, inline: false },
          { name: '❌ HWID Recebido', value: `\`${hwidCliente}\``, inline: false }
        ]
      });
      return res.json({ success: true, valid: false, reason: 'hwid_mismatch' });
    }

    if (!dados.hwid && hwidCliente) {
      dados.hwid = hwidCliente;
      saveDB();
    }

    return res.json({
      success: true,
      valid: true,
      justRedeemed: false,
      data: {
        discordId: dados.discordId,
        username: dados.username || null,
        createdAt: dados.createdAt || null,
        redeemedAt: dados.redeemedAt,
        sessionExpiresAt: dados.sessionExpiresAt,
        sessionRemainingSeconds: Math.max(
          0,
          Math.floor((dados.sessionExpiresAt - agora) / 1000)
        ),
        status: dados.status,
        hwid: dados.hwid || null
      }
    });
  } catch (error) {
    logErro('KEY_VALIDATE', 'Erro interno ao validar key:', error);
    return res.status(500).json({
      success: false,
      valid: false,
      reason: 'erro_interno'
    });
  }
});

// ============================================================
// MENSAGEM GLOBAL — ABA EXCLUSIVA DO CRIADOR (ROBLOX ID: 4200878493)
// ============================================================

let ultimoAvisoGlobal = {
  id: '0',
  title: '📢 Aviso Admins',
  message: '',
  duration: 6
};

app.get('/api/v2/global-message', (req, res) => {
  return res.json({
    success: true,
    data: ultimoAvisoGlobal
  });
});

app.post('/api/v2/global-message', async (req, res) => {
  const { userId, id, title, message, duration } = req.body || {};

  if (Number(userId) !== CREATOR_ROBLOX_ID) {
    logErro('GLOBAL_MSG', `Tentativa não autorizada de aviso global por userId=${userId}`);
    return res.status(403).json({
      success: false,
      error: 'Apenas o criador pode enviar mensagem global.'
    });
  }

  const textoLimpo = String(message || '').trim();
  if (!textoLimpo) {
    return res.status(400).json({
      success: false,
      error: 'A mensagem não pode estar vazia.'
    });
  }

  ultimoAvisoGlobal = {
    id: String(id || Date.now()),
    title: String(title || '📢 Aviso Admins').trim() || '📢 Aviso Admins',
    message: textoLimpo,
    duration: Number(duration) || 6
  };

  audit(`ROBLOX:${userId}`, 'global_message', 'ALL_PLAYERS', {
    title: ultimoAvisoGlobal.title,
    message: textoLimpo
  });

  await enviarLogDiscord({
    titulo: '📣 Mensagem Global Enviada no Hub',
    cor: 0x9b59b6,
    campos: [
      { name: '🏷️ Título', value: ultimoAvisoGlobal.title, inline: true },
      { name: '⏱️ Duração', value: `${ultimoAvisoGlobal.duration}s`, inline: true },
      { name: '💬 Mensagem', value: textoLimpo, inline: false }
    ]
  });

  return res.json({
    success: true,
    data: ultimoAvisoGlobal
  });
});

// ============================================================
// COMANDOS REMOTOS VIA API (CRIADOR + WHITELIST ATIVA -> ALVOS)
// ============================================================

const ACOES_PERMITIDAS = new Set([
  'freeze',
  'unfreeze',
  'kill',
  'kick',
  'bring',
  'fling',
  'spam',
  'unspam',
  'jumpscare'
]);

const pendingCommandsByTarget = new Map();
const COMMAND_TTL_MS = 60 * 1000;

function limparComandosExpirados() {
  const agora = Date.now();
  for (const [chave, fila] of pendingCommandsByTarget.entries()) {
    const validos = fila.filter(item => agora - item.createdAt <= COMMAND_TTL_MS);
    if (validos.length > 0) {
      pendingCommandsByTarget.set(chave, validos);
    } else {
      pendingCommandsByTarget.delete(chave);
    }
  }
}

function consumirComandosAlvo(userId, nick) {
  limparComandosExpirados();

  const chaves = [];
  if (userId) chaves.push(`id:${String(userId).trim()}`);
  if (nick) chaves.push(`nick:${String(nick).trim().toLowerCase()}`);

  const entregues = [];
  for (const chave of chaves) {
    const fila = pendingCommandsByTarget.get(chave);
    if (fila && fila.length > 0) {
      entregues.push(...fila);
      pendingCommandsByTarget.delete(chave);
    }
  }

  return entregues;
}

function estaNaWhitelistAtiva(identificador) {
  if (!identificador) return false;

  const chaveExata = String(identificador).trim();
  const chaveMinuscula = chaveExata.toLowerCase();
  const agora = Date.now();

  for (const [chave, dados] of usuariosLiberados.entries()) {
    const chaveMap = String(chave).trim();
    const coincideChave =
      chaveMap === chaveExata ||
      chaveMap.toLowerCase() === chaveMinuscula;

    const coincideUserId =
      typeof dados === 'object' &&
      dados?.robloxUserId &&
      String(dados.robloxUserId).trim() === chaveExata;

    if (coincideChave || coincideUserId) {
      const expiraEm = typeof dados === 'object' ? dados.expiraEm : dados;

      if (expiraEm === 'perm' || Number(expiraEm) > agora) {
        return true;
      }

      usuariosLiberados.delete(chave);
      syncDB();
      return false;
    }
  }

  return false;
}

function podeEnviarComando(senderUserId, senderNick) {
  const idNum = Number(senderUserId);
  const idStr = senderUserId ? String(senderUserId).trim() : '';

  if (
    (idNum && idNum === CREATOR_ROBLOX_ID) ||
    (idStr && idStr === String(ID_DONO))
  ) {
    return true;
  }

  return (
    estaNaWhitelistAtiva(idStr) ||
    estaNaWhitelistAtiva(senderNick)
  );
}

app.post('/api/v2/commands', async (req, res) => {
  const {
    senderUserId,
    senderNick,
    targetUserId,
    targetNick,
    action,
    params
  } = req.body || {};

  if (!podeEnviarComando(senderUserId, senderNick)) {
    return res.status(403).json({
      success: false,
      error: 'Sem permissão ou whitelist expirada para enviar comandos.'
    });
  }

  const acaoLimpa = String(action || '').trim().toLowerCase();
  if (!ACOES_PERMITIDAS.has(acaoLimpa)) {
    return res.status(400).json({
      success: false,
      error: 'Ação inválida.'
    });
  }

  const alvoIdLimpo = targetUserId ? String(targetUserId).trim() : '';
  const alvoNickLimpo = targetNick ? String(targetNick).trim().toLowerCase() : '';

  if (!alvoIdLimpo && !alvoNickLimpo) {
    return res.status(400).json({
      success: false,
      error: 'Informe targetUserId ou targetNick.'
    });
  }

  limparComandosExpirados();

  const chaveAlvo = alvoIdLimpo ? `id:${alvoIdLimpo}` : `nick:${alvoNickLimpo}`;
  const filaAtual = pendingCommandsByTarget.get(chaveAlvo) || [];

  const novoComando = {
    id: crypto.randomUUID(),
    action: acaoLimpa,
    params: params && typeof params === 'object' ? params : {},
    createdAt: Date.now()
  };

  filaAtual.push(novoComando);
  pendingCommandsByTarget.set(chaveAlvo, filaAtual);

  audit(
    senderNick || senderUserId || 'ADMIN_ROBLOX',
    `remote_command_${acaoLimpa}`,
    targetNick || targetUserId
  );

  await enviarLogDiscord({
    titulo: '⚡ Comando Remoto Executado',
    cor: 0xe67e22,
    campos: [
      { name: '🧙 Autor', value: `\`${senderNick || senderUserId}\``, inline: true },
      { name: '🎯 Alvo', value: `\`${targetNick || targetUserId}\``, inline: true },
      { name: '💥 Ação', value: `\`${acaoLimpa.toUpperCase()}\``, inline: true }
    ]
  });

  return res.json({
    success: true,
    command: novoComando
  });
});

app.get('/api/v2/sync', (req, res) => {
  const userId = req.query.userId || req.query.userid || '';
  const nick = req.query.nick || '';

  const commands = consumirComandosAlvo(userId, nick);

  return res.json({
    success: true,
    data: {
      maintenance: modoManutencao,
      globalMessage: ultimoAvisoGlobal,
      commands
    }
  });
});

app.listen(port, '0.0.0.0', () => {
  logConsole('WEB', `RD4X API rodando na porta ${port}`);
});

// ============================================================
// DISCORD CLIENT
// ============================================================

client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildPresences
  ]
});

// ============================================================
// READY
// ============================================================

client.once('ready', async () => {
  logConsole('DISCORD', `Bot online como ${client.user.tag}!`);
  logConsole('DISCORD', `Servidores conectados: ${client.guilds.cache.size}`);

  await enviarLogDiscord({
    titulo: '🟢 RD4X Bot Iniciado',
    description: `Conectado como **${client.user.tag}**.\nServidor web ativo na porta \`${port}\`.`,
    cor: 0x00ff88,
    campos: [
      { name: '💎 Clientes VIP', value: `\`${usuariosLiberados.size}\``, inline: true },
      { name: '🎫 Tickets Ativos', value: `\`${ticketsAtivos.size}\``, inline: true },
      { name: '🎮 Execuções Totais', value: `\`${totalExecucoesGlobais}\``, inline: true }
    ]
  });

  // ========================================================
  // SLASH COMMANDS
  // ========================================================

  try {
    if (DISCORD_CLIENT_ID && GUILD_ID) {
      const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);

      const commandsBody = [
        new SlashCommandBuilder()
          .setName('convite')
          .setDescription('Gera um convite permanente do servidor.')
          .toJSON(),
        new SlashCommandBuilder()
          .setName('botinfo')
          .setDescription('Exibe informações, status e estatísticas do RD4X Bot.')
          .toJSON(),
        new SlashCommandBuilder()
          .setName('status-vip')
          .setDescription('Consulta o status VIP de um nick do Roblox.')
          .addStringOption(option =>
            option
              .setName('nick')
              .setDescription('Nick do jogador no Roblox')
              .setRequired(true)
          )
          .toJSON()
      ];

      await rest.put(
        Routes.applicationGuildCommands(DISCORD_CLIENT_ID, GUILD_ID),
        { body: commandsBody }
      );

      logConsole('DISCORD', 'Slash commands registrados com sucesso.');
    }
  } catch (error) {
    logErro('SLASH', 'Erro ao registrar slash commands:', error);
  }

  let i = 0;
  setInterval(() => {
    const lista = [
      { name: modoManutencao ? '🔧 Em Manutenção' : 'RD4X Hub | Tickets 🎫', type: 0 },
      { name: `${usuariosLiberados.size} Clientes VIP 💎`, type: 3 },
      { name: `${totalExecucoesGlobais} Execuções 🎮`, type: 0 },
      { name: '!ajuda | Suporte 🎫', type: 2 }
    ];

    client.user.setActivity(lista[i].name, { type: lista[i].type });
    i = (i + 1) % lista.length;
  }, 15000);

  // ========================================================
  // VERIFICAÇÃO AUTOMÁTICA DE EXPIRAÇÃO VIP
  // ========================================================

  setInterval(async () => {
    const agora = Date.now();
    let alterou = false;

    for (const [nick, dados] of usuariosLiberados.entries()) {
      if (dados.expiraEm && dados.expiraEm !== 'perm') {
        const restante = Number(dados.expiraEm) - agora;

        if (restante > 0 && restante <= 172800000 && !dados.avisadoExpiracao) {
          dados.avisadoExpiracao = true;
          alterou = true;

          if (dados.discordId) {
            const user = await client.users.fetch(dados.discordId).catch(() => null);
            if (user) {
              await user
                .send(
                  `⚠️ **Aviso de Expiração — RD4X Hub**\n\n` +
                  `Seu painel VIP para **${nick}** expira em menos de 48 horas. ` +
                  `Abra um ticket para renovar.`
                )
                .catch(() => {});
            }
          }

          await enviarLogDiscord({
            titulo: '⏳ Aviso de Expiração Enviado (48h)',
            description: `O cliente **${nick}** (${dados.discordId ? `<@${dados.discordId}>` : 'Sem Discord'}) foi notificado.`,
            cor: 0xf1c40f
          });
        }

        if (restante <= 0) {
          const guild = await getGuild();

          if (guild && dados.discordId && ID_CARGO_CLIENTE) {
            const member = await guild.members.fetch(dados.discordId).catch(() => null);
            if (member) {
              await member.roles.remove(ID_CARGO_CLIENTE).catch(() => {});
            }
          }

          usuariosLiberados.delete(nick);
          alterou = true;
          audit('SYSTEM', 'expiration', nick);

          await enviarLogDiscord({
            titulo: '⌛ Plano VIP Expirado e Removido',
            cor: 0xe74c3c,
            campos: [
              { name: '👤 Nick Roblox', value: `\`${nick}\``, inline: true },
              {
                name: '🆔 Discord',
                value: dados.discordId ? `<@${dados.discordId}>` : '`Não vinculado`',
                inline: true
              }
            ]
          });
        }
      }
    }

    if (alterou) syncDB();
  }, 60000);

  // ========================================================
  // INATIVIDADE DE TICKETS
  // ========================================================

  setInterval(async () => {
    const agora = Date.now();
    let alterou = false;

    for (const [idCanal, dados] of ticketsAtivos.entries()) {
      if (
        dados.ultimoContato &&
        agora - dados.ultimoContato >= 57600000 &&
        !dados.avisoInatividade
      ) {
        dados.avisoInatividade = true;
        alterou = true;

        const canal = client.channels.cache.get(idCanal);
        if (canal) {
          await canal
            .send(
              '⏱️ **Aviso de Inatividade:** este ticket está sem respostas há 16 horas e poderá ser encerrado em breve.'
            )
            .catch(() => {});
        }
      }
    }

    if (alterou) syncDB();
  }, 300000);
});

// ============================================================
// EVENTOS EXTRAS DE AUDITORIA DO SERVIDOR (LOGS COMPLETOS)
// ============================================================

client.on('guildMemberAdd', async member => {
  logConsole('MEMBRO', `Entrou no servidor: ${member.user.tag} (${member.id})`);
  await enviarLogDiscord({
    titulo: '📥 Membro Entrou no Servidor',
    cor: 0x2ecc71,
    thumbnail: member.user.displayAvatarURL({ size: 128 }),
    campos: [
      { name: '👤 Usuário', value: `${member} (\`${member.user.tag}\`)`, inline: true },
      { name: '🆔 ID', value: `\`${member.id}\``, inline: true },
      {
        name: '📅 Conta Criada',
        value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`,
        inline: true
      }
    ]
  });
});

client.on('guildMemberRemove', async member => {
  logConsole('MEMBRO', `Saiu do servidor: ${member.user?.tag || member.id}`);
  await enviarLogDiscord({
    titulo: '📤 Membro Saiu do Servidor',
    cor: 0xe74c3c,
    campos: [
      { name: '👤 Usuário', value: `\`${member.user?.tag || 'Desconhecido'}\``, inline: true },
      { name: '🆔 ID', value: `\`${member.id}\``, inline: true }
    ]
  });
});

client.on('messageDelete', async message => {
  if (!message.guild || message.author?.bot) return;
  if (!message.content && message.attachments.size === 0) return;

  await enviarLogDiscord({
    titulo: '🗑️ Mensagem Apagada',
    cor: 0x95a5a6,
    campos: [
      { name: '👤 Autor', value: `${message.author} (\`${message.author.tag}\`)`, inline: true },
      { name: '💬 Canal', value: `${message.channel}`, inline: true },
      {
        name: '📝 Conteúdo',
        value: message.content ? message.content.slice(0, 1000) : '*[Apenas anexo]*',
        inline: false
      }
    ]
  });
});

client.on('messageUpdate', async (oldMessage, newMessage) => {
  if (!newMessage.guild || newMessage.author?.bot) return;
  if (oldMessage.content === newMessage.content) return;
  if (!oldMessage.content && !newMessage.content) return;

  await enviarLogDiscord({
    titulo: '✏️ Mensagem Editada',
    cor: 0xf39c12,
    campos: [
      { name: '👤 Autor', value: `${newMessage.author} (\`${newMessage.author.tag}\`)`, inline: true },
      { name: '💬 Canal', value: `${newMessage.channel}`, inline: true },
      { name: 'Antes', value: (oldMessage.content || 'Vazio').slice(0, 500), inline: false },
      { name: 'Depois', value: (newMessage.content || 'Vazio').slice(0, 500), inline: false }
    ]
  });
});

// ============================================================
// LOGS DE TICKET
// ============================================================

async function registrarLogTicket(
  guild,
  idTicket,
  tituloGeral,
  usuario,
  novoEvento,
  cor = 0xff0033
) {
  const dados = ticketsAtivos.get(idTicket) || {
    logs: [],
    messageId: null,
    ultimoContato: Date.now(),
    status: 'open'
  };

  dados.logs.push(`• [<t:${Math.floor(Date.now() / 1000)}:R>] ${novoEvento}`);
  dados.ultimoContato = Date.now();
  ticketsAtivos.set(idTicket, dados);
  syncDB();

  if (!ID_CANAL_LOGS) return;

  const canalLogs = guild.channels.cache.get(ID_CANAL_LOGS);
  if (!canalLogs) return;

  const embed = new EmbedBuilder()
    .setTitle(`🎫 Atendimento — ${tituloGeral}`)
    .setColor(cor)
    .setDescription(
      `**Usuário:** ${usuario}\n\n` +
      `**Histórico:**\n` +
      `${dados.logs.slice(-20).join('\n')}`
    )
    .setFooter({ text: 'RD4X Hub • Logs de Atendimento' })
    .setTimestamp();

  try {
    if (dados.messageId) {
      const msg = await canalLogs.messages.fetch(dados.messageId);
      await msg.edit({ embeds: [embed] });
    } else {
      const msg = await canalLogs.send({ embeds: [embed] });
      dados.messageId = msg.id;
      ticketsAtivos.set(idTicket, dados);
      syncDB();
    }
  } catch {}
}

// ============================================================
// DADOS DE TICKET
// ============================================================

function ticketData(channelId, userId) {
  return (
    ticketsAtivos.get(channelId) || {
      userId,
      status: 'open',
      prioridade: 'normal',
      tags: [],
      notas: [],
      logs: [],
      ultimoContato: Date.now(),
      avisoInatividade: false
    }
  );
}

// ============================================================
// CONSULTA ROBLOX (!check)
// ============================================================

async function buscarPlayerRoblox(nickConsulta) {
  const termo = String(nickConsulta || '').trim();
  if (!termo) return null;

  try {
    const searchUrl = `https://users.roblox.com/v1/users/search?keyword=${encodeURIComponent(termo)}&limit=10`;
    const searchRes = await fetch(searchUrl);
    let candidato = null;

    if (searchRes.ok) {
      const searchData = await searchRes.json();
      const lista = Array.isArray(searchData?.data) ? searchData.data : [];

      if (lista.length > 0) {
        const termoLower = termo.toLowerCase();
        candidato =
          lista.find(u => String(u.name || '').toLowerCase() === termoLower) ||
          lista.find(u => String(u.displayName || '').toLowerCase() === termoLower) ||
          lista.find(u => String(u.name || '').toLowerCase().startsWith(termoLower)) ||
          lista.find(u => String(u.name || '').toLowerCase().includes(termoLower)) ||
          lista[0];
      }
    }

    if (!candidato) {
      const exactRes = await fetch('https://users.roblox.com/v1/usernames/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          usernames: [termo],
          excludeBannedUsers: false
        })
      });

      if (exactRes.ok) {
        const exactData = await exactRes.json();
        if (Array.isArray(exactData?.data) && exactData.data.length > 0) {
          candidato = exactData.data[0];
        }
      }
    }

    if (!candidato?.id) return null;

    let detalhes = candidato;
    const userRes = await fetch(`https://users.roblox.com/v1/users/${candidato.id}`);
    if (userRes.ok) {
      detalhes = await userRes.json();
    }

    let avatarUrl = null;
    const thumbUrl = `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${candidato.id}&size=150x150&format=Png&isCircular=false`;
    const thumbRes = await fetch(thumbUrl);
    if (thumbRes.ok) {
      const thumbData = await thumbRes.json();
      avatarUrl = thumbData?.data?.[0]?.imageUrl || null;
    }

    return {
      id: detalhes.id || candidato.id,
      name: detalhes.name || candidato.name,
      displayName: detalhes.displayName || candidato.displayName || candidato.name,
      created: detalhes.created || null,
      isBanned: detalhes.isBanned === true,
      avatarUrl
    };
  } catch (err) {
    logErro('ROBLOX_CHECK', 'Erro ao consultar API do Roblox:', err);
    return null;
  }
}

function formatarDataEIdadeCheck(createdIso) {
  if (!createdIso) return 'Indisponivel';
  const criacao = new Date(createdIso);
  if (Number.isNaN(criacao.getTime())) return 'Indisponivel';

  const agora = new Date();
  const diffMs = Math.max(0, agora.getTime() - criacao.getTime());
  const diasTotais = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const anos = Math.floor(diasTotais / 365);
  const dias = diasTotais % 365;

  const dataStr = criacao.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });

  if (anos > 0) {
    return `${dataStr} (${anos}a ${dias}d)`;
  }
  return `${dataStr} (${diasTotais}d)`;
}

function resolverStatusCheck(player) {
  const nickLower = String(player.name || '').toLowerCase();
  const idStr = String(player.id || '');

  const naBlacklist =
    blacklist.has(nickLower) ||
    blacklist.has(player.name) ||
    blacklist.has(idStr);

  if (naBlacklist) {
    return { status: 'BLACKLIST', cor: 0x0a0a0a };
  }

  const registro =
    usuariosLiberados.get(nickLower) ||
    usuariosLiberados.get(player.name) ||
    usuariosLiberados.get(idStr) ||
    null;

  const planoRaw = String(
    registro?.plano || registro?.plan || registro?.tier || ''
  ).toUpperCase();

  if (planoRaw === 'VIP' || registro) {
    return { status: 'VIP', cor: 0xd4af37 };
  }

  return { status: 'FREE', cor: 0x7e2a3d };
}

// ============================================================
// MENSAGENS E COMANDOS
// ============================================================

client.on('messageCreate', async message => {
  // ========================================================
  // INTEGRAÇÃO DE TICKETS — ARCLO
  // ========================================================

  if (message.author.bot && message.channel.id === ID_CANAL_LOGS_ARCLO) {
    try {
      const conteudo = [
        message.content || '',
        ...message.embeds.map(embed =>
          [
            embed.title || '',
            embed.description || '',
            ...(embed.fields || []).map(field => field.value || '')
          ].join('\n')
        )
      ].join('\n');

      if (
        !conteudo.includes('[RD4X_TICKET_CREATE]') ||
        !conteudo.includes('[END_RD4X_TICKET_CREATE]') ||
        !conteudo.includes('ACTION: CREATE_TICKET') ||
        !conteudo.includes('SOURCE: ARCLO')
      ) {
        return;
      }

      const obterCampo = nome => {
        const resultado = conteudo.match(
          new RegExp('^\\s*' + nome + '\\s*:\\s*(.*?)\\s*$', 'im')
        );
        return resultado ? resultado[1].trim() : '';
      };

      const userId = obterCampo('USER_ID');
      const username = obterCampo('USERNAME');
      const sourceChannelId = obterCampo('CHANNEL_ID');

      if (
        !/^\d{17,20}$/.test(userId) ||
        !/^\d{17,20}$/.test(sourceChannelId) ||
        !username
      ) {
        logErro('ARCLO', 'Dados inválidos na solicitação de ticket.');
        return;
      }

      const guild = message.guild;
      if (!guild) return;

      const sourceChannel = await guild.channels.fetch(sourceChannelId).catch(() => null);
      if (!sourceChannel) {
        logErro('ARCLO', `Canal de origem não encontrado: ${sourceChannelId}`);
        return;
      }

      const member = await guild.members.fetch(userId).catch(() => null);
      if (!member) {
        logErro('ARCLO', `Usuário não encontrado: ${userId}`);
        return;
      }

      logConsole('ARCLO', `Solicitação recebida de ${member.user.tag}`);

      const agora = new Date();
      const horas = (agora.getUTCHours() - 3 + 24) % 24;

      if (horas < 6 || horas >= 22) {
        await member
          .send('🌙 **Atendimento encerrado.** Funcionamento: **06:00 às 22:00**.')
          .catch(() => {});
        return;
      }

      if (blacklist.has(member.user.username) || blacklist.has(member.id)) {
        await member.send('❌ Você está bloqueado de abrir tickets.').catch(() => {});
        return;
      }

      const nomeCanal = `ticket-${member.user.username}`.toLowerCase();
      const existente = guild.channels.cache.find(c => c.name === nomeCanal);
      if (existente) {
        logConsole('ARCLO', `Usuário já possui ticket: ${existente.id}`);
        return;
      }

      const ultimo = Number(cooldownTickets.get(member.id) || 0);
      const restante = 60000 - (Date.now() - ultimo);

      if (ultimo && restante > 0) {
        logConsole('ARCLO', `Solicitação duplicada ou em cooldown: ${member.id}`);
        return;
      }

      cooldownTickets.set(member.id, Date.now());
      syncDB();

      const parentCategory = sourceChannel.parentId || null;

      const channel = await guild.channels.create({
        name: nomeCanal,
        type: ChannelType.GuildText,
        parent: parentCategory,
        permissionOverwrites: [
          { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
          {
            id: member.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory
            ]
          },
          {
            id: ID_DONO,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory
            ]
          },
          {
            id: ID_CARGO_ADMIN,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory
            ]
          }
        ]
      });

      ticketsAtivos.set(channel.id, {
        userId: member.id,
        username: member.user.username,
        status: 'aberto',
        prioridade: 'normal',
        pagamento: 'aguardando_comprovante',
        tags: ['venda'],
        notas: [],
        logs: [],
        ultimoContato: Date.now(),
        avisoInatividade: false
      });

      syncDB();

      await channel.send({
        content:
          `<@${member.id}>\n\n` +
          `💳 **Para adquirir seu Painel Admin**\n\n` +
          `Envie o PIX para:\n` +
          `\`${CHAVE_PIX}\`\n\n` +
          `Depois envie seu **nick do Roblox**, **plano/duração** e o **comprovante de pagamento**.`,
        allowedMentions: { users: [member.id] }
      });

      await channel.send({
        content: `Aguarde a análise do comprovante. <@&${ID_CARGO_ADMIN}>`,
        allowedMentions: { roles: [ID_CARGO_ADMIN] }
      });

      await registrarLogTicket(
        guild,
        channel.id,
        nomeCanal,
        `<@${member.id}>`,
        '🟢 Ticket criado via Arclo.',
        0xff0033
      );

      audit(member.user.tag, 'ticket_create', channel.id, { source: 'ARCLO' });
      logConsole('ARCLO', `Ticket criado com sucesso: ${channel.id}`);
    } catch (error) {
      logErro('ARCLO', 'Erro ao criar ticket:', error);
    }

    return;
  }

  // ========================================================
  // BLOQUEIO DE OUTROS BOTS
  // ========================================================

  if (message.author.bot) return;

  // ========================================================
  // MONITORAMENTO DE MENSAGENS EM TICKETS
  // ========================================================

  if (message.channel.name?.startsWith('ticket-')) {
    const dados = ticketData(message.channel.id, message.author.id);
    dados.ultimoContato = Date.now();
    dados.avisoInatividade = false;

    if (message.attachments.size > 0) {
      dados.pagamento = 'comprovante_recebido';

      await message
        .reply('Aguarde um momento, você já vai ser respondido! ⌛')
        .catch(() => {});

      await registrarLogTicket(
        message.guild,
        message.channel.id,
        message.channel.name,
        `<@${message.author.id}>`,
        '📷 Comprovante/anexo recebido.',
        0xffaa00
      );
    }

    ticketsAtivos.set(message.channel.id, dados);
    syncDB();
  }

  const args = message.content.trim().split(/\s+/);
  const comando = (args[0] || '').toLowerCase();
  const admin = isAdmin(message.member, message.author.id);

  // ========================================================
  // GERAR KEY (BOTÃO NO CANAL)
  // ========================================================

  if (comando === '!gerar') {
    if (ID_CANAL_GERAR && message.channel.id !== ID_CANAL_GERAR) {
      return;
    }

    await message.delete().catch(() => {});

    const rowGerarKey = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('rd4x_gerar_senha')
        .setLabel('Gerar Key')
        .setEmoji('🔑')
        .setStyle(ButtonStyle.Success)
    );

    return message.channel.send({
      content: '🔑 **Sistema de Geração de Key — RD4X Hub**\nClique no botão abaixo para gerar sua chave temporária:',
      components: [rowGerarKey]
    });
  }

  // ========================================================
  // CHECK PLAYER ROBLOX
  // ========================================================

  if (comando === '!check') {
    if (!admin) {
      return message.reply('❌ Sem permissão.');
    }

    const nickBuscado = args.slice(1).join(' ').trim();
    if (!nickBuscado) {
      return message.reply('⚠️ Use `!check [nick do Roblox]`');
    }

    const msgAguarde = await message.reply(
      `🔍 Buscando player mais próximo de **${nickBuscado}**...`
    );

    const player = await buscarPlayerRoblox(nickBuscado);

    if (!player) {
      return msgAguarde.edit(`❌ Nenhum player encontrado para **${nickBuscado}**.`);
    }

    const { status, cor } = resolverStatusCheck(player);
    const dataEIdade = formatarDataEIdadeCheck(player.created);
    const statusBan = player.isBanned ? 'Banido' : 'Não banido';
    const urlPerfil = `https://www.roblox.com/users/${player.id}/profile`;

    const embedCheck = new EmbedBuilder()
      .setTitle('🔎 Player Encontrado — Roblox')
      .setColor(cor)
      .addFields(
        { name: 'Nome', value: `\`${player.name}\``, inline: true },
        { name: 'ID', value: `\`${player.id}\``, inline: true },
        { name: 'Display Name', value: `\`${player.displayName}\``, inline: true },
        { name: 'Plano', value: `\`${status}\``, inline: true },
        { name: 'Data e Idade', value: dataEIdade, inline: true },
        { name: 'Banimento', value: statusBan, inline: true },
        { name: 'Perfil', value: `[Abrir perfil no Roblox](${urlPerfil})`, inline: false }
      )
      .setTimestamp();

    if (player.avatarUrl) {
      embedCheck.setThumbnail(player.avatarUrl);
    }

    return msgAguarde.edit({
      content: null,
      embeds: [embedCheck]
    });
  }

  // ========================================================
  // ADMIN HELP
  // ========================================================

  if (comando === '!admin_help' || comando === '!adminhelp') {
    if (!admin) {
      return message.reply('❌ Apenas administradores do RD4X podem usar este comando!');
    }

    const embed = new EmbedBuilder()
      .setTitle('🛡️ RD4X — Central de Comandos Staff')
      .setColor(0xff0033)
      .addFields(
        {
          name: '🎫 Tickets',
          value: '`!painel` • `!fechar` • `!suporte` • `!assumir` • `!tickets` • `!addmembro` • `!remmembro` • `!renomear`'
        },
        {
          name: '🔑 Clientes & VIP',
          value: '`!liberar` • `!renovar` • `!retirarpainel` • `!status` • `!tempo` • `!info` • `!clientes` • `!check`'
        },
        {
          name: '🔄 HWID & Segurança',
          value: '`!resetarhwid` • `!blacklist` • `!unblacklist` • `!verblacklist` • `!logs`'
        },
        {
          name: '📋 Organização de Atendimento',
          value: '`!prioridade` • `!tag` • `!nota` • `!resumo`'
        },
        {
          name: '📢 Comunicação & Moderação',
          value: '`!anuncio` • `!dm` • `!limpar`'
        },
        {
          name: '👑 Exclusivo do Dono',
          value: '`!financeiro` • `!manutencao` • `!backup`'
        }
      )
      .setTimestamp();

    return message.reply({ embeds: [embed] });
  }

  // ========================================================
  // FINANCEIRO (DONO)
  // ========================================================

  if (comando === '!financeiro' || comando === '!vendas') {
    if (!isOwner(message.author.id)) {
      return message.reply('❌ Este comando é exclusivo do Dono.');
    }

    const total = historicoVendas.reduce((a, v) => a + Number(v.valor || 0), 0);
    const ultimas = historicoVendas
      .slice(-5)
      .reverse()
      .map(v => `• **${v.nick}** — R$ ${Number(v.valor || 0).toFixed(2)}`)
      .join('\n') || 'Nenhuma venda registrada.';

    return message.reply({
      embeds: [
        new EmbedBuilder()
          .setTitle('📈 RD4X — Relatório Financeiro')
          .setColor(0xff0033)
          .addFields(
            { name: '💎 Clientes ativos', value: String(usuariosLiberados.size), inline: true },
            { name: '🎮 Execuções', value: String(totalExecucoesGlobais), inline: true },
            { name: '💰 Faturamento', value: `R$ ${total.toFixed(2)}`, inline: true },
            { name: '📦 Vendas totais', value: String(historicoVendas.length), inline: true },
            { name: '🧾 Últimas 5 vendas', value: ultimas, inline: false }
          )
          .setTimestamp()
      ]
    });
  }

  // ========================================================
  // MODO MANUTENÇÃO (DONO) — NOVO
  // ========================================================

  if (comando === '!manutencao') {
    if (!isOwner(message.author.id)) {
      return message.reply('❌ Este comando é exclusivo do Dono.');
    }

    const acao = (args[1] || '').toLowerCase();
    if (!['on', 'off'].includes(acao)) {
      return message.reply(
        `⚠️ Status atual: **${modoManutencao ? 'ATIVADA' : 'DESATIVADA'}**.\nUse \`!manutencao on [motivo]\` ou \`!manutencao off\`.`
      );
    }

    if (acao === 'on') {
      modoManutencao = true;
      motivoManutencao = args.slice(2).join(' ').trim() || 'Sistema em manutenção temporária.';
    } else {
      modoManutencao = false;
    }

    syncDB();
    audit(message.author.tag, 'maintenance_toggle', acao.toUpperCase(), { motivo: motivoManutencao });

    await enviarLogDiscord({
      titulo: modoManutencao ? '🔧 Modo Manutenção ATIVADO' : '✅ Modo Manutenção DESATIVADO',
      description: modoManutencao ? `**Motivo:** ${motivoManutencao}` : 'O acesso ao hub foi normalizado.',
      cor: modoManutencao ? 0xe67e22 : 0x2ecc71,
      campos: [{ name: '👑 Alterado por', value: `${message.author}`, inline: true }]
    });

    return message.reply(
      modoManutencao
        ? `🔧 Modo manutenção **ATIVADO**.\nMotivo: **${motivoManutencao}**`
        : '✅ Modo manutenção **DESATIVADO**. Todos os clientes podem acessar novamente.'
    );
  }

  // ========================================================
  // BACKUP DO BANCO (DONO) — NOVO
  // ========================================================

  if (comando === '!backup') {
    if (!isOwner(message.author.id)) {
      return message.reply('❌ Este comando é exclusivo do Dono.');
    }

    try {
      syncDB();
      saveDB(true);

      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupFileName = `rd4x-backup-${stamp}.json`;
      const backupFilePath = path.join(BACKUP_DIR, backupFileName);
      const conteudoJson = JSON.stringify(db, null, 2);

      fs.writeFileSync(backupFilePath, conteudoJson, 'utf8');

      const attachment = new AttachmentBuilder(Buffer.from(conteudoJson, 'utf8'), {
        name: backupFileName
      });

      audit(message.author.tag, 'database_backup', backupFileName);

      await enviarLogDiscord({
        titulo: '💾 Backup Manual do Banco Realizado',
        cor: 0x3498db,
        campos: [
          { name: '👑 Solicitante', value: `${message.author}`, inline: true },
          { name: '📁 Arquivo', value: `\`${backupFileName}\``, inline: true }
        ]
      });

      return message.reply({
        content: `💾 Backup gerado com sucesso! (${usuariosLiberados.size} clientes VIP salvos)`,
        files: [attachment]
      });
    } catch (err) {
      logErro('BACKUP', 'Erro ao gerar backup:', err);
      return message.reply('❌ Falha ao gerar o backup do banco de dados.');
    }
  }

  // ========================================================
  // LOGS DE AUDITORIA (!logs) — NOVO
  // ========================================================

  if (comando === '!logs') {
    if (!admin) {
      return message.reply('❌ Sem permissão!');
    }

    const qtd = Math.min(Math.max(parseInt(args[1], 10) || 10, 1), 20);
    const recentes = db.auditoria.slice(-qtd).reverse();

    if (recentes.length === 0) {
      return message.reply('📭 Nenhum registro de auditoria encontrado.');
    }

    const linhas = recentes.map(item => {
      const ts = Math.floor(new Date(item.at).getTime() / 1000);
      return `• <t:${ts}:t> **${item.actor}** → \`${item.action}\` (${item.target || '—'})`;
    });

    const embed = new EmbedBuilder()
      .setTitle(`📜 Últimos ${recentes.length} Logs de Auditoria`)
      .setColor(0xff0033)
      .setDescription(linhas.join('\n').slice(0, 4000))
      .setTimestamp();

    return message.reply({ embeds: [embed] });
  }

  // ========================================================
  // INFO COMPLETA DO CLIENTE (!info) — NOVO
  // ========================================================

  if (comando === '!info') {
    if (!admin) {
      return message.reply('❌ Sem permissão!');
    }

    const nick = args[1];
    if (!nick) {
      return message.reply('⚠️ Use `!info [nick]`');
    }

    const dados = usuariosLiberados.get(nick);
    if (!dados) {
      return message.reply(`❌ **${nick}** não está cadastrado como VIP.`);
    }

    const validade =
      dados.expiraEm === 'perm'
        ? '♾️ Permanente'
        : `${formatarDuracaoMs(Number(dados.expiraEm) - Date.now())} (<t:${Math.floor(Number(dados.expiraEm) / 1000)}:R>)`;

    const embed = new EmbedBuilder()
      .setTitle(`💎 Ficha do Cliente VIP — ${nick}`)
      .setColor(0xd4af37)
      .addFields(
        { name: '👤 Nick Roblox', value: `\`${nick}\``, inline: true },
        {
          name: '🆔 Discord',
          value: dados.discordId ? `<@${dados.discordId}> (\`${dados.discordId}\`)` : '`Não vinculado`',
          inline: true
        },
        { name: '⏳ Validade', value: validade, inline: false },
        { name: '💻 HWID', value: `\`${dados.hwid || 'LIVRE'}\``, inline: false },
        { name: '💰 Valor Pago', value: `R$ ${Number(dados.valorPago || 0).toFixed(2)}`, inline: true },
        {
          name: '📅 Data da Compra',
          value: dados.dataVenda
            ? `<t:${Math.floor(new Date(dados.dataVenda).getTime() / 1000)}:f>`
            : 'Não registrada',
          inline: true
        }
      )
      .setTimestamp();

    return message.reply({ embeds: [embed] });
  }

  // ========================================================
  // LISTAR CLIENTES VIP (!clientes) — NOVO
  // ========================================================

  if (comando === '!clientes') {
    if (!admin) {
      return message.reply('❌ Sem permissão!');
    }

    if (usuariosLiberados.size === 0) {
      return message.reply('📭 Nenhum cliente VIP ativo no momento.');
    }

    const lista = [...usuariosLiberados.entries()].map(([nick, d], idx) => {
      const tempoStr =
        d.expiraEm === 'perm'
          ? 'Perm'
          : formatarDuracaoMs(Number(d.expiraEm) - Date.now());
      return `**${idx + 1}.** \`${nick}\` • ⏳ ${tempoStr} • 💻 ${d.hwid === 'LIVRE' ? 'Livre' : 'Vinculado'}`;
    });

    const embed = new EmbedBuilder()
      .setTitle(`💎 Clientes VIP Ativos (${usuariosLiberados.size})`)
      .setColor(0xd4af37)
      .setDescription(lista.slice(0, 30).join('\n'))
      .setFooter({
        text:
          lista.length > 30
            ? `Exibindo 30 de ${lista.length} clientes.`
            : 'RD4X Hub • Gestão de Clientes'
      })
      .setTimestamp();

    return message.reply({ embeds: [embed] });
  }

  // ========================================================
  // RENOVAR VIP (!renovar) — NOVO
  // ========================================================

  if (comando === '!renovar') {
    if (!admin) {
      return message.reply('❌ Sem permissão!');
    }

    const tempo = (args[1] || '').toLowerCase();
    const nick = args[2];
    const valorExtra = parseFloat(args[3]) || 0;

    if (!tempo || !nick) {
      return message.reply('⚠️ Use `!renovar [tempo] [nick] [valor_opcional]` (ex: `!renovar 30d Player123 15`)');
    }

    const dados = usuariosLiberados.get(nick);
    if (!dados) {
      return message.reply(`❌ **${nick}** não possui cadastro VIP. Use \`!liberar\` para cadastrar.`);
    }

    let novoExpiraEm;
    if (tempo === 'perm' || tempo === 'permanente') {
      novoExpiraEm = 'perm';
    } else {
      const match = tempo.match(/^(\d+)(d|m|h)?$/);
      if (!match) {
        return message.reply('⚠️ Tempo inválido. Exemplos: `7d`, `15d`, `1m`, `perm`.');
      }

      const qtd = Number(match[1]);
      const dias = match[2] === 'm' ? qtd * 30 : match[2] === 'h' ? qtd / 24 : qtd;
      const baseTempo =
        dados.expiraEm !== 'perm' && Number(dados.expiraEm) > Date.now()
          ? Number(dados.expiraEm)
          : Date.now();

      novoExpiraEm = baseTempo + dias * 86400000;
    }

    dados.expiraEm = novoExpiraEm;
    dados.avisadoExpiracao = false;
    dados.valorPago = Number(dados.valorPago || 0) + valorExtra;
    usuariosLiberados.set(nick, dados);

    if (valorExtra > 0) {
      historicoVendas.push({
        nick,
        valor: valorExtra,
        tipo: 'renovacao',
        data: new Date().toISOString()
      });
    }

    audit(message.author.tag, 'renew_vip', nick, { tempo, valorExtra });
    syncDB();

    await enviarLogDiscord({
      titulo: '🔄 Plano VIP Renovado',
      cor: 0x2ecc71,
      campos: [
        { name: '👤 Nick Roblox', value: `\`${nick}\``, inline: true },
        { name: '⏳ Adicionado', value: `\`${tempo}\``, inline: true },
        { name: '💰 Valor', value: `R$ ${valorExtra.toFixed(2)}`, inline: true },
        { name: '🛡️ Staff', value: `${message.author}`, inline: true }
      ]
    });

    return message.reply(`✅ Plano VIP de **${nick}** renovado por **${tempo}**!`);
  }

  // ========================================================
  // RESET HWID
  // ========================================================

  if (comando === '!resetarhwid') {
    if (!admin) {
      return message.reply('❌ Sem permissão!');
    }

    const nick = args[1];
    if (!nick) {
      return message.reply('⚠️ Use `!resetarhwid [nick]`');
    }

    const dados = usuariosLiberados.get(nick);
    if (!dados) {
      return message.reply(`❌ **${nick}** não possui cadastro ativo.`);
    }

    const hwidAnterior = dados.hwid || 'LIVRE';
    dados.hwid = 'LIVRE';
    dados.hwidResetAt = new Date().toISOString();
    usuariosLiberados.set(nick, dados);

    audit(message.author.tag, 'reset_hwid', nick, { hwidAnterior });
    syncDB();

    await enviarLogDiscord({
      titulo: '🔄 HWID Resetado',
      cor: 0x3498db,
      campos: [
        { name: '👤 Nick Roblox', value: `\`${nick}\``, inline: true },
        { name: '🛡️ Staff', value: `${message.author}`, inline: true },
        { name: '🔓 HWID Anterior', value: `\`${hwidAnterior}\``, inline: false }
      ]
    });

    return message.reply(
      `🔄 HWID de **${nick}** resetado. O próximo aparelho válido será vinculado.`
    );
  }

  // ========================================================
  // BLACKLIST / UNBLACKLIST / VERBLACKLIST
  // ========================================================

  if (comando === '!blacklist') {
    if (!admin) {
      return message.reply('❌ Sem permissão!');
    }

    const valor = args[1];
    const motivo = args.slice(2).join(' ').trim() || 'Sem motivo especificado';

    if (!valor) {
      return message.reply('⚠️ Use `!blacklist [nick/id] [motivo_opcional]`');
    }

    blacklist.add(valor);
    audit(message.author.tag, 'blacklist', valor, { motivo });
    syncDB();

    await enviarLogDiscord({
      titulo: '🚫 Adicionado à Blacklist',
      cor: 0x111111,
      campos: [
        { name: '🎯 Alvo', value: `\`${valor}\``, inline: true },
        { name: '🛡️ Staff', value: `${message.author}`, inline: true },
        { name: '📝 Motivo', value: motivo, inline: false }
      ]
    });

    return message.reply(`🚫 **${valor}** foi adicionado à blacklist.\nMotivo: *${motivo}*`);
  }

  if (comando === '!unblacklist') {
    if (!admin) {
      return message.reply('❌ Sem permissão!');
    }

    const valor = args[1];
    if (!valor) {
      return message.reply('⚠️ Use `!unblacklist [nick/id]`');
    }

    blacklist.delete(valor);
    audit(message.author.tag, 'unblacklist', valor);
    syncDB();

    await enviarLogDiscord({
      titulo: '✅ Removido da Blacklist',
      cor: 0x2ecc71,
      campos: [
        { name: '🎯 Alvo', value: `\`${valor}\``, inline: true },
        { name: '🛡️ Staff', value: `${message.author}`, inline: true }
      ]
    });

    return message.reply(`✅ **${valor}** foi removido da blacklist.`);
  }

  if (comando === '!verblacklist') {
    if (!admin) {
      return message.reply('❌ Sem permissão!');
    }

    if (blacklist.size === 0) {
      return message.reply('✅ A blacklist está vazia.');
    }

    const itens = [...blacklist].map((item, i) => `**${i + 1}.** \`${item}\``).join('\n');
    return message.reply({
      embeds: [
        new EmbedBuilder()
          .setTitle(`🚫 Blacklist RD4X (${blacklist.size})`)
          .setColor(0x111111)
          .setDescription(itens.slice(0, 4000))
          .setTimestamp()
      ]
    });
  }

  // ========================================================
  // LIBERAR ACESSO VIP
  // ========================================================

  if (comando === '!liberar') {
    if (!admin) {
      return message.reply('❌ Sem permissão!');
    }

    const tempo = (args[1] || '').toLowerCase();
    const nick = args[2];

    let mencao = message.mentions.members.first() || null;
    let discordIdAlvo = mencao?.id || null;

    if (!discordIdAlvo && message.channel.name?.startsWith('ticket-')) {
      const dadosTicket = ticketsAtivos.get(message.channel.id);
      if (dadosTicket?.userId) {
        discordIdAlvo = String(dadosTicket.userId);
        mencao = await message.guild.members.fetch(discordIdAlvo).catch(() => null);
      }
    }

    const valor = parseFloat(args[3] || args[4]) || 0;

    if (!tempo || !nick) {
      return message.reply(
        '⚠️ Use `!liberar [tempo] [nick] [valor]` (ou mencione `@membro` fora de ticket).'
      );
    }

    let expiraEm;
    if (tempo === 'perm' || tempo === 'permanente') {
      expiraEm = 'perm';
    } else {
      const match = tempo.match(/^(\d+)(d|m|h)?$/);
      if (!match) {
        return message.reply('⚠️ Tempo inválido. Exemplos: `3d`, `12d`, `1m`, `2m`, `perm`.');
      }

      const qtd = Number(match[1]);
      const dias = match[2] === 'm' ? qtd * 30 : match[2] === 'h' ? qtd / 24 : qtd;
      expiraEm = Date.now() + dias * 86400000;
    }

    usuariosLiberados.set(nick, {
      expiraEm,
      plano: 'VIP',
      discordId: discordIdAlvo,
      avisadoExpiracao: false,
      hwid: 'LIVRE',
      valorPago: valor,
      dataVenda: new Date().toISOString()
    });

    if (valor > 0) {
      historicoVendas.push({
        nick,
        valor,
        data: new Date().toISOString()
      });
    }

    if (mencao && ID_CARGO_CLIENTE) {
      await mencao.roles.add(ID_CARGO_CLIENTE).catch(() => {});
    }

    audit(message.author.tag, 'release', nick, {
      tempo,
      valor,
      plano: 'VIP',
      discordId: discordIdAlvo
    });

    db.releaseWindow.push(Date.now());
    db.releaseWindow = db.releaseWindow.filter(t => Date.now() - t < 900000);

    if (db.releaseWindow.length > 50) {
      incident('mass_release_threshold', 'critical', {
        count: db.releaseWindow.length
      });
    }

    syncDB();

    await enviarLogDiscord({
      titulo: '💎 Novo Acesso VIP Liberado',
      cor: 0x00ff88,
      campos: [
        { name: '👤 Nick Roblox', value: `\`${nick}\``, inline: true },
        { name: '⏳ Duração', value: `\`${tempo}\``, inline: true },
        { name: '💰 Valor', value: `R$ ${valor.toFixed(2)}`, inline: true },
        {
          name: '🆔 Cliente Discord',
          value: discordIdAlvo ? `<@${discordIdAlvo}>` : '`Não vinculado`',
          inline: true
        },
        { name: '🛡️ Liberado por', value: `${message.author}`, inline: true }
      ]
    });

    if (message.channel.name?.startsWith('ticket-')) {
      await registrarLogTicket(
        message.guild,
        message.channel.id,
        message.channel.name,
        discordIdAlvo ? `<@${discordIdAlvo}>` : nick,
        `💎 Acesso VIP liberado para **${nick}** (${tempo}) por **${message.author.tag}**.`,
        0x00ff88
      );
    }

    return message.reply(
      `✅ Acesso **VIP** liberado para **${nick}** por **${tempo}**${
        discordIdAlvo ? ` • Cargo concedido a <@${discordIdAlvo}>.` : ''
      }`
    );
  }

  // ========================================================
  // REVOGAR PAINEL
  // ========================================================

  if (comando === '!retirarpainel') {
    if (!admin) {
      return message.reply('❌ Sem permissão!');
    }

    const nick = args[1];
    if (!nick) {
      return message.reply('⚠️ Use `!retirarpainel [nick]`');
    }

    const dados = usuariosLiberados.get(nick);
    const guild = message.guild;

    if (dados?.discordId && ID_CARGO_CLIENTE) {
      const member = await guild.members.fetch(dados.discordId).catch(() => null);
      if (member) {
        await member.roles.remove(ID_CARGO_CLIENTE).catch(() => {});
      }
    }

    usuariosLiberados.delete(nick);
    audit(message.author.tag, 'revoke_panel', nick);
    syncDB();

    await enviarLogDiscord({
      titulo: '🔒 Acesso VIP Revogado',
      cor: 0xe74c3c,
      campos: [
        { name: '👤 Nick Roblox', value: `\`${nick}\``, inline: true },
        { name: '🛡️ Revogado por', value: `${message.author}`, inline: true }
      ]
    });

    return message.reply(`🔒 Painel de **${nick}** revogado.`);
  }

  // ========================================================
  // STATUS E TEMPO
  // ========================================================

  if (comando === '!status') {
    const nick = args[1];
    if (!nick) {
      return message.reply('⚠️ Use `!status [nick]`');
    }

    return message.reply(
      usuariosLiberados.has(nick) || nick === ID_DONO
        ? `🟢 **${nick}** possui painel ativo.`
        : `🔴 **${nick}** não possui registro ativo.`
    );
  }

  if (comando === '!tempo') {
    const nick = args[1];
    if (!nick) {
      return message.reply('⚠️ Use `!tempo [nick]`');
    }

    const dados = usuariosLiberados.get(nick);
    if (!dados) {
      return message.reply(`❌ **${nick}** não está cadastrado.`);
    }

    if (dados.expiraEm === 'perm') {
      return message.reply(`♾️ **${nick}** possui painel permanente.`);
    }

    const restante = dados.expiraEm - Date.now();
    if (restante <= 0) {
      return message.reply(`⏱️ O painel de **${nick}** já expirou.`);
    }

    return message.reply(
      `⏳ Restam aproximadamente **${formatarDuracaoMs(restante)}** para **${nick}**.`
    );
  }

  // ========================================================
  // COMANDOS DE TICKET (SUPORTE, ASSUMIR, PRIORIDADE, TAG, NOTA, RESUMO)
  // ========================================================

  if (comando === '!suporte') {
    return message.reply({
      content: `🆘 **Ajuda solicitada!**\n\nAguarde os administradores. <@&${ID_CARGO_ADMIN}>`,
      allowedMentions: { roles: [ID_CARGO_ADMIN] }
    });
  }

  if (comando === '!assumir') {
    if (!admin) return message.reply('❌ Sem permissão!');
    if (!message.channel.name.startsWith('ticket-')) {
      return message.reply('❌ Use dentro de um ticket.');
    }

    const dados = ticketData(message.channel.id, message.author.id);
    dados.assumidoPor = {
      id: message.author.id,
      tag: message.author.tag,
      at: new Date().toISOString()
    };
    dados.status = 'em_atendimento';

    ticketsAtivos.set(message.channel.id, dados);
    audit(message.author.tag, 'ticket_takeover', message.channel.name);
    syncDB();

    await registrarLogTicket(
      message.guild,
      message.channel.id,
      message.channel.name,
      `<@${message.author.id}>`,
      `🧑‍💻 Ticket assumido por **${message.author.tag}**.`,
      0x3498db
    );

    return message.reply(`🧑‍💻 Ticket assumido por **${message.author.tag}**.`);
  }

  if (comando === '!prioridade') {
    if (!admin) return message.reply('❌ Sem permissão!');
    if (!message.channel.name.startsWith('ticket-')) {
      return message.reply('❌ Use dentro de um ticket.');
    }

    const p = (args[1] || '').toLowerCase();
    if (!['baixa', 'normal', 'alta', 'urgente'].includes(p)) {
      return message.reply('⚠️ Use: `baixa`, `normal`, `alta` ou `urgente`.');
    }

    const dados = ticketData(message.channel.id);
    dados.prioridade = p;
    ticketsAtivos.set(message.channel.id, dados);

    audit(message.author.tag, 'ticket_priority', message.channel.name, { prioridade: p });
    syncDB();

    return message.reply(`🚦 Prioridade definida como **${p}**.`);
  }

  if (comando === '!tag') {
    if (!admin) return message.reply('❌ Sem permissão!');
    if (!message.channel.name.startsWith('ticket-')) {
      return message.reply('❌ Use dentro de um ticket.');
    }

    const tag = args.slice(1).join(' ');
    if (!tag) return message.reply('⚠️ Use `!tag pagamento`, por exemplo.');

    const dados = ticketData(message.channel.id);
    dados.tags ||= [];
    if (!dados.tags.includes(tag)) {
      dados.tags.push(tag);
    }

    ticketsAtivos.set(message.channel.id, dados);
    syncDB();

    return message.reply(`🏷️ Tag **${tag}** adicionada.`);
  }

  if (comando === '!nota') {
    if (!admin) return message.reply('❌ Sem permissão!');
    if (!message.channel.name.startsWith('ticket-')) {
      return message.reply('❌ Use dentro de um ticket.');
    }

    const nota = args.slice(1).join(' ');
    if (!nota) return message.reply('⚠️ Escreva a nota.');

    const dados = ticketData(message.channel.id);
    dados.notas ||= [];
    dados.notas.push({
      by: message.author.tag,
      text: nota,
      at: new Date().toISOString()
    });

    ticketsAtivos.set(message.channel.id, dados);
    audit(message.author.tag, 'ticket_note', message.channel.name);
    syncDB();

    return message.reply('📝 Nota interna registrada.');
  }

  if (comando === '!resumo') {
    if (!admin) return message.reply('❌ Sem permissão!');
    if (!message.channel.name.startsWith('ticket-')) {
      return message.reply('❌ Use dentro de um ticket.');
    }

    const dados = ticketData(message.channel.id);

    return message.reply({
      embeds: [
        new EmbedBuilder()
          .setTitle(`🎫 Resumo — ${message.channel.name}`)
          .setColor(0xff0033)
          .addFields(
            { name: 'Status', value: dados.status || 'open', inline: true },
            { name: 'Prioridade', value: dados.prioridade || 'normal', inline: true },
            { name: 'Pagamento', value: dados.pagamento || 'não informado', inline: true },
            { name: 'Responsável', value: dados.assumidoPor?.tag || 'não assumido', inline: true },
            { name: 'Tags', value: dados.tags?.join(', ') || 'nenhuma', inline: true },
            {
              name: 'Notas',
              value: dados.notas?.length ? `${dados.notas.length} nota(s)` : 'nenhuma',
              inline: true
            }
          )
          .setTimestamp()
      ]
    });
  }

  // ========================================================
  // NOVOS COMANDOS DE GESTÃO DE TICKETS (!tickets, !addmembro, !remmembro, !renomear)
  // ========================================================

  if (comando === '!tickets') {
    if (!admin) return message.reply('❌ Sem permissão!');

    if (ticketsAtivos.size === 0) {
      return message.reply('📭 Nenhum ticket ativo no momento.');
    }

    const linhas = [...ticketsAtivos.entries()].map(([chId, t], i) => {
      const resp = t.assumidoPor?.tag ? `• Staff: **${t.assumidoPor.tag}**` : '• *Sem staff*';
      return `**${i + 1}.** <#${chId}> (${t.prioridade || 'normal'}) ${resp}`;
    });

    return message.reply({
      embeds: [
        new EmbedBuilder()
          .setTitle(`🎫 Tickets Abertos (${ticketsAtivos.size})`)
          .setColor(0xff0033)
          .setDescription(linhas.join('\n').slice(0, 4000))
          .setTimestamp()
      ]
    });
  }

  if (comando === '!addmembro') {
    if (!admin) return message.reply('❌ Sem permissão!');
    if (!message.channel.name.startsWith('ticket-')) {
      return message.reply('❌ Use dentro de um ticket.');
    }

    const membro = message.mentions.members.first();
    if (!membro) {
      return message.reply('⚠️ Mencione o membro que deseja adicionar: `!addmembro @usuario`');
    }

    await message.channel.permissionOverwrites.edit(membro.id, {
      ViewChannel: true,
      SendMessages: true,
      ReadMessageHistory: true
    });

    audit(message.author.tag, 'ticket_add_member', message.channel.name, { added: membro.id });
    return message.reply(`➕ ${membro} foi adicionado a este ticket.`);
  }

  if (comando === '!remmembro') {
    if (!admin) return message.reply('❌ Sem permissão!');
    if (!message.channel.name.startsWith('ticket-')) {
      return message.reply('❌ Use dentro de um ticket.');
    }

    const membro = message.mentions.members.first();
    if (!membro) {
      return message.reply('⚠️ Mencione o membro que deseja remover: `!remmembro @usuario`');
    }

    await message.channel.permissionOverwrites.delete(membro.id).catch(() => {});
    audit(message.author.tag, 'ticket_remove_member', message.channel.name, { removed: membro.id });
    return message.reply(`➖ ${membro} foi removido deste ticket.`);
  }

  if (comando === '!renomear') {
    if (!admin) return message.reply('❌ Sem permissão!');
    if (!message.channel.name.startsWith('ticket-')) {
      return message.reply('❌ Use dentro de um ticket.');
    }

    const novoNome = args
      .slice(1)
      .join('-')
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '');

    if (!novoNome) {
      return message.reply('⚠️ Use `!renomear [novo-nome]`');
    }

    const nomeFinal = novoNome.startsWith('ticket-') ? novoNome : `ticket-${novoNome}`;
    await message.channel.setName(nomeFinal);
    audit(message.author.tag, 'ticket_rename', nomeFinal);
    return message.reply(`✏️ Canal renomeado para **#${nomeFinal}**.`);
  }

  // ========================================================
  // NOVOS COMANDOS DE COMUNICAÇÃO E MODERAÇÃO (!anuncio, !dm, !limpar)
  // ========================================================

  if (comando === '!anuncio') {
    if (!admin) return message.reply('❌ Sem permissão!');

    const canalAlvo = message.mentions.channels.first();
    const texto = canalAlvo
      ? args.slice(2).join(' ').trim()
      : args.slice(1).join(' ').trim();

    if (!texto) {
      return message.reply('⚠️ Use `!anuncio [#canal_opcional] [mensagem]`');
    }

    const destino = canalAlvo || message.channel;
    const embedAnuncio = new EmbedBuilder()
      .setTitle('📢 Comunicado Oficial — RD4X Hub')
      .setDescription(texto)
      .setColor(0xff0033)
      .setFooter({ text: `Enviado por ${message.author.tag}` })
      .setTimestamp();

    await destino.send({ embeds: [embedAnuncio] });
    await message.delete().catch(() => {});

    audit(message.author.tag, 'announcement_sent', destino.id);
    return;
  }

  if (comando === '!dm') {
    if (!admin) return message.reply('❌ Sem permissão!');

    const alvo = message.mentions.users.first();
    const mensagemDm = args.slice(2).join(' ').trim();

    if (!alvo || !mensagemDm) {
      return message.reply('⚠️ Use `!dm @usuario [mensagem]`');
    }

    try {
      await alvo.send({
        embeds: [
          new EmbedBuilder()
            .setTitle('📩 Mensagem da Equipe — RD4X Hub')
            .setDescription(mensagemDm)
            .setColor(0xff0033)
            .setTimestamp()
        ]
      });

      audit(message.author.tag, 'staff_dm_sent', alvo.id);
      return message.reply(`✅ Mensagem enviada no privado de **${alvo.tag}**.`);
    } catch {
      return message.reply('❌ Não foi possível enviar DM (privado fechado).');
    }
  }

  if (comando === '!limpar') {
    if (!admin) return message.reply('❌ Sem permissão!');

    const qtd = parseInt(args[1], 10);
    if (!qtd || qtd < 1 || qtd > 100) {
      return message.reply('⚠️ Informe um número entre **1** e **100**: `!limpar 20`');
    }

    await message.delete().catch(() => {});
    const apagadas = await message.channel.bulkDelete(qtd, true).catch(() => null);

    audit(message.author.tag, 'bulk_delete', message.channel.id, {
      deleted: apagadas?.size || 0
    });

    const aviso = await message.channel.send(
      `🧹 **${apagadas?.size || 0}** mensagens apagadas por **${message.author.tag}**.`
    );
    setTimeout(() => aviso.delete().catch(() => {}), 4000);
    return;
  }

  // ========================================================
  // PAINEL DE TICKETS
  // ========================================================

  if (comando === '!painel') {
    const embed = new EmbedBuilder()
      .setColor(0xff0000)
      .setTitle(`${message.guild.name} SUPORTE\nTICKETS`)
      .setDescription(
        '## **Suporte**\n\n' +
        '>>> **Para começar seu atendimento, selecione uma das opções abaixo e aguarde a resposta dos administradores.**\n\n' +
        '**Clique Aqui ↓**'
      )
      .setImage('https://i.ibb.co/MD37N7Wk/lv-0-20261104110433.jpg');

    const menu = new StringSelectMenuBuilder()
      .setCustomId('criar_ticket')
      .setPlaceholder('🎟️ Selecione o tipo de atendimento')
      .addOptions(
        {
          label: 'Sistema de Compras',
          description: 'Adquirir ou renovar seu Painel Admin.',
          value: 'compras',
          emoji: '🛒'
        },
        {
          label: 'Reports',
          description: 'Denunciar jogadores ou situações.',
          value: 'reports',
          emoji: '🚨'
        },
        {
          label: 'Reclamações',
          description: 'Registrar uma reclamação.',
          value: 'reclamacoes',
          emoji: '⚠️'
        },
        {
          label: 'Atendimento Geral',
          description: 'Falar com nossa equipe.',
          value: 'geral',
          emoji: '💬'
        }
      );

    const row = new ActionRowBuilder().addComponents(menu);
    await message.delete().catch(() => {});

    return message.channel.send({
      embeds: [embed],
      components: [row]
    });
  }

  // ========================================================
  // AJUDA
  // ========================================================

  if (comando === '!ajuda' || comando === '!help') {
    return message.reply({
      embeds: [
        new EmbedBuilder()
          .setTitle('🤖 Central de Ajuda — RD4X Hub')
          .setColor(0xff0033)
          .setDescription('Comandos para clientes e atendimento.')
          .addFields(
            {
              name: '🎫 Atendimento',
              value: '`!suporte` — chama a equipe.\n`/botinfo` — informações do bot.'
            },
            {
              name: '⏳ Seu painel',
              value:
                '`!tempo [nick]` — tempo restante.\n' +
                '`!status [nick]` — situação do painel.\n' +
                '`/status-vip` — consulta rápida por barra.'
            },
            {
              name: '🛡️ Staff',
              value: 'Administradores: use `!admin_help` para ver todos os comandos.'
            }
          )
          .setTimestamp()
      ]
    });
  }

  // ========================================================
  // FECHAR TICKET
  // ========================================================

  if (comando === '!fechar') {
    if (!message.channel.name.startsWith('ticket-')) {
      return message.reply('❌ Este comando só pode ser usado dentro de um ticket!');
    }

    if (!admin) {
      return message.reply('❌ Apenas a equipe pode fechar tickets.');
    }

    await message.reply('🔒 Gerando transcript e encerrando o ticket...');

    let transcriptPath = null;

    try {
      const mensagens = await message.channel.messages.fetch({ limit: 100 });
      const texto = mensagens
        .reverse()
        .map(m => `[${m.createdAt.toLocaleString('pt-BR')}] ${m.author.tag}: ${m.content}`)
        .join('\n');

      transcriptPath = path.join(
        TRANSCRIPT_DIR,
        `transcript-${message.channel.id}-${Date.now()}.txt`
      );

      fs.writeFileSync(transcriptPath, texto, 'utf8');

      const attachment = new AttachmentBuilder(Buffer.from(texto, 'utf8'), {
        name: path.basename(transcriptPath)
      });

      const canalLogs = message.guild.channels.cache.get(ID_CANAL_LOGS);
      if (canalLogs) {
        await canalLogs
          .send({
            content: `📑 **Transcript:** ${message.channel.name} fechado por **${message.author.tag}**.`,
            files: [attachment]
          })
          .catch(() => {});
      }
    } catch (e) {
      logErro('TRANSCRIPT', 'Erro ao gerar transcript:', e);
    }

    const dados = ticketData(message.channel.id);
    dados.status = 'closed';
    dados.closedBy = message.author.tag;
    dados.closedAt = new Date().toISOString();

    ticketsAtivos.set(message.channel.id, dados);
    audit(message.author.tag, 'ticket_close', message.channel.name, { transcriptPath });

    await registrarLogTicket(
      message.guild,
      message.channel.id,
      message.channel.name,
      `<@${message.author.id}>`,
      `🔒 Ticket encerrado por **${message.author.tag}** e transcript salvo.`,
      0xff0033
    );

    syncDB();

    setTimeout(async () => {
      ticketsAtivos.delete(message.channel.id);
      syncDB();
      await message.channel.delete().catch(() => {});
    }, 3000);

    return;
  }
});

// ============================================================
// INTERAÇÕES (SLASH COMMANDS, BOTÕES E MENUS)
// ============================================================

client.on('interactionCreate', async interaction => {
  // ==========================================================
  // SLASH: /botinfo
  // ==========================================================

  if (interaction.isChatInputCommand() && interaction.commandName === 'botinfo') {
    const uptimeSeg = Math.floor(process.uptime());
    const horas = Math.floor(uptimeSeg / 3600);
    const mins = Math.floor((uptimeSeg % 3600) / 60);

    return interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setTitle('🤖 RD4X Hub — Status do Sistema')
          .setColor(0xff0033)
          .addFields(
            { name: '💎 Clientes VIP', value: `\`${usuariosLiberados.size}\``, inline: true },
            { name: '🎮 Execuções', value: `\`${totalExecucoesGlobais}\``, inline: true },
            { name: '🎫 Tickets Ativos', value: `\`${ticketsAtivos.size}\``, inline: true },
            { name: '⏱️ Uptime', value: `\`${horas}h ${mins}m\``, inline: true },
            { name: '📶 Ping', value: `\`${client.ws.ping}ms\``, inline: true },
            {
              name: '🔧 Manutenção',
              value: modoManutencao ? '`Ativada`' : '`Normal`',
              inline: true
            }
          )
          .setTimestamp()
      ],
      ephemeral: true
    });
  }

  // ==========================================================
  // SLASH: /status-vip
  // ==========================================================

  if (interaction.isChatInputCommand() && interaction.commandName === 'status-vip') {
    const nick = interaction.options.getString('nick', true).trim();
    const dados = usuariosLiberados.get(nick);

    if (!dados && nick !== ID_DONO) {
      return interaction.reply({
        content: `🔴 **${nick}** não possui painel VIP ativo.`,
        ephemeral: true
      });
    }

    const tempo =
      nick === ID_DONO || dados?.expiraEm === 'perm'
        ? '♾️ Permanente'
        : formatarDuracaoMs(Number(dados.expiraEm) - Date.now());

    return interaction.reply({
      content: `🟢 **${nick}** possui painel **VIP** ativo!\n⏳ Tempo restante: **${tempo}**`,
      ephemeral: true
    });
  }

  // ==========================================================
  // SLASH: /convite
  // ==========================================================

  if (interaction.isChatInputCommand() && interaction.commandName === 'convite') {
    try {
      if (!isAdmin(interaction.member, interaction.user.id)) {
        return interaction.reply({
          content: '❌ Apenas administradores podem gerar convites.',
          ephemeral: true
        });
      }

      await interaction.deferReply({ ephemeral: true });

      const guild = interaction.guild;
      if (!guild) {
        return interaction.editReply('❌ Este comando só pode ser usado dentro de um servidor.');
      }

      const canais = await guild.channels.fetch();
      const canal =
        guild.systemChannel &&
        guild.systemChannel
          .permissionsFor(client.user)
          ?.has(PermissionFlagsBits.CreateInstantInvite)
          ? guild.systemChannel
          : canais.find(
              c =>
                c &&
                c.type === ChannelType.GuildText &&
                c.permissionsFor(client.user)?.has(PermissionFlagsBits.CreateInstantInvite)
            );

      if (!canal) {
        return interaction.editReply(
          '❌ Não encontrei um canal onde o RD4X possa criar convites.'
        );
      }

      const invite = await canal.createInvite({
        maxAge: 0,
        maxUses: 0,
        temporary: false,
        unique: true,
        reason: 'Convite permanente gerado pelo RD4X'
      });

      audit(interaction.user.tag, 'permanent_invite_created', guild.id, {
        inviteCode: invite.code,
        channelId: canal.id
      });

      await enviarLogDiscord({
        titulo: '🔗 Convite Permanente Gerado',
        cor: 0x3498db,
        campos: [
          { name: '🛡️ Criado por', value: `${interaction.user}`, inline: true },
          { name: '💬 Canal', value: `${canal}`, inline: true },
          { name: '🔑 Código', value: `\`${invite.code}\``, inline: true }
        ]
      });

      return interaction.editReply({
        content:
          '🔗 **Convite permanente do RD4X Team**\n\n' +
          `https://discord.gg/${invite.code}\n\n` +
          '♾️ **Validade:** Permanente\n' +
          '👥 **Limite de usos:** Ilimitado\n' +
          '🤖 **Criado por:** RD4X'
      });
    } catch (error) {
      logErro('CONVITE', 'Erro ao gerar convite:', error);
      if (interaction.deferred || interaction.replied) {
        return interaction.editReply('❌ Erro ao gerar o convite permanente.');
      }
      return interaction.reply({
        content: '❌ Erro ao gerar o convite permanente.',
        ephemeral: true
      });
    }
  }

  // ==========================================================
  // BOTÃO: GERAR PRODUCT KEY
  // ==========================================================

  if (interaction.isButton() && interaction.customId === 'rd4x_gerar_senha') {
    try {
      await interaction.deferReply({ ephemeral: true });

      const discordId = String(interaction.user.id);
      const username = interaction.user.globalName || interaction.user.username || null;

      if (!db.productKeys || typeof db.productKeys !== 'object') {
        db.productKeys = {};
      }

      let productKey = null;
      let productKeyHash = null;

      for (let attempt = 0; attempt < 10; attempt++) {
        const candidate = generateProductKey();
        const candidateHash = hashProductKey(candidate);

        if (!db.productKeys[candidateHash]) {
          productKey = candidate;
          productKeyHash = candidateHash;
          break;
        }
      }

      if (!productKey || !productKeyHash) {
        logErro('PRODUCT_KEY', 'Não foi possível gerar uma Key única.');
        return interaction.editReply({
          content: '❌ Não foi possível gerar sua Key agora. Tente novamente.'
        });
      }

      const agora = Date.now();

      db.productKeys[productKeyHash] = {
        discordId,
        username,
        createdAt: agora,
        redeemedAt: null,
        expiresAt: agora + 5 * 60 * 1000,
        sessionExpiresAt: null,
        status: 'active',
        hwid: null
      };

      saveDB(true);

      const registered = db.productKeys[productKeyHash];
      if (!registered || String(registered.discordId) !== discordId) {
        logErro('PRODUCT_KEY', 'Falha ao confirmar registro da Key.');
        delete db.productKeys[productKeyHash];
        saveDB(true);

        return interaction.editReply({
          content: '❌ Ocorreu um erro ao registrar sua Key. Tente novamente.'
        });
      }

      audit(discordId, 'product_key_generated', discordId, {
        username,
        keyHash: productKeyHash,
        expiresAt: registered.expiresAt
      });

      await enviarLogDiscord({
        titulo: '🔑 Nova Product Key Gerada',
        cor: 0x2ecc71,
        campos: [
          { name: '👤 Usuário', value: `<@${discordId}> (\`${username || discordId}\`)`, inline: true },
          { name: '⏳ Expira em', value: '`5 minutos` (se não resgatada)', inline: true }
        ]
      });

      try {
        return await interaction.editReply({
          content:
            `🔑 **Sua RD4X Key foi gerada!**\n\n` +
            `\`${productKey}\`\n\n` +
            `⏳ Ela expira em **5 minutos** se não for utilizada.\n` +
            `📋 Copie a Key e cole no sistema de verificação.\n\n` +
            `⚠️ Não compartilhe esta Key com ninguém.`
        });
      } catch (replyError) {
        if (replyError?.code === 10062) {
          logErro('PRODUCT_KEY', 'Interação expirada (10062). A Key já foi registrada.');
          return null;
        }
        throw replyError;
      }
    } catch (error) {
      logErro('PRODUCT_KEY', 'Erro ao gerar Key:', error);
      if (error?.code === 10062 || error?.code === 40060) return null;

      if (interaction.isRepliable()) {
        try {
          return await interaction.editReply({
            content: '❌ Não foi possível gerar sua Key agora. Tente novamente.'
          });
        } catch {
          return null;
        }
      }
    }
  }

  // ==========================================================
  // SELECT MENU: CRIAR TICKET
  // ==========================================================

  if (!interaction.isStringSelectMenu() || interaction.customId !== 'criar_ticket') {
    return;
  }

  const modalidade = interaction.values[0];
  const modalidadesValidas = ['compras', 'reports', 'reclamacoes', 'geral'];

  if (!modalidadesValidas.includes(modalidade)) {
    return interaction.reply({
      content: '❌ Modalidade inválida.',
      ephemeral: true
    });
  }

  const menuReset = new StringSelectMenuBuilder()
    .setCustomId('criar_ticket')
    .setPlaceholder('🎟️ Selecione o tipo de atendimento')
    .addOptions(
      {
        label: 'Sistema de Compras',
        description: 'Adquirir ou renovar seu Painel Admin.',
        value: 'compras',
        emoji: '🛒'
      },
      {
        label: 'Reports',
        description: 'Denunciar jogadores ou situações.',
        value: 'reports',
        emoji: '🚨'
      },
      {
        label: 'Reclamações',
        description: 'Registrar uma reclamação.',
        value: 'reclamacoes',
        emoji: '⚠️'
      },
      {
        label: 'Atendimento Geral',
        description: 'Falar com nossa equipe.',
        value: 'geral',
        emoji: '💬'
      }
    );

  const rowReset = new ActionRowBuilder().addComponents(menuReset);
  await interaction.message.edit({ components: [rowReset] }).catch(() => {});

  const guild = interaction.guild;
  const member = interaction.member;

  const agora = new Date();
  const horas = (agora.getUTCHours() - 3 + 24) % 24;

  if (horas < 6 || horas >= 22) {
    return interaction.reply({
      content: '🌙 **Atendimento encerrado.** Funcionamento: **06:00 às 22:00**.',
      ephemeral: true
    });
  }

  const ultimo = Number(cooldownTickets.get(member.id) || 0);
  const restante = 60000 - (Date.now() - ultimo);

  if (ultimo && restante > 0) {
    return interaction.reply({
      content: `⏳ Aguarde **${Math.ceil(restante / 1000)} segundos** para abrir outro ticket.`,
      ephemeral: true
    });
  }

  if (blacklist.has(member.user.username) || blacklist.has(member.id)) {
    return interaction.reply({
      content: '❌ Você está bloqueado de abrir tickets.',
      ephemeral: true
    });
  }

  const nomeCanal = `ticket-${member.user.username}`.toLowerCase();
  const existente = guild.channels.cache.find(c => c.name === nomeCanal);

  if (existente) {
    return interaction.reply({
      content: `❌ Você já possui um ticket aberto: ${existente}`,
      ephemeral: true
    });
  }

  cooldownTickets.set(member.id, Date.now());
  const parentCategory = interaction.channel.parentId;

  const channel = await guild.channels.create({
    name: nomeCanal,
    type: ChannelType.GuildText,
    parent: parentCategory,
    permissionOverwrites: [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      {
        id: member.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory
        ]
      },
      {
        id: ID_DONO,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory
        ]
      },
      {
        id: ID_CARGO_ADMIN,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory
        ]
      }
    ]
  });

  ticketsAtivos.set(channel.id, {
    userId: member.id,
    username: member.user.username,
    status: 'aberto',
    prioridade: 'normal',
    tipo: modalidade,
    pagamento: modalidade === 'compras' ? 'aguardando_comprovante' : null,
    tags: [modalidade],
    notas: [],
    logs: [],
    ultimoContato: Date.now(),
    avisoInatividade: false
  });

  syncDB();

  const mensagensModalidade = {
    compras:
      `💳 **Sistema de Compras**\n\n` +
      `Para adquirir seu Painel Admin, envie o PIX para:\n` +
      `\`${CHAVE_PIX}\`\n\n` +
      `Depois informe seu **nick do Roblox**, **plano/duração** e envie o **comprovante de pagamento**.`,

    reports:
      `🚨 **Sistema de Reports**\n\n` +
      `Descreva detalhadamente sua denúncia.\n\n` +
      `Informe o usuário envolvido, explique o ocorrido e envie provas, como imagens ou vídeos, se possível.`,

    reclamacoes:
      `⚠️ **Reclamações**\n\n` +
      `Conte detalhadamente o motivo da sua reclamação.\n\n` +
      `Explique o que aconteceu e envie imagens ou outras evidências, caso tenha.`,

    geral:
      `💬 **Atendimento Geral**\n\n` +
      `Olá! Como podemos ajudar?\n\n` +
      `Descreva sua dúvida ou solicitação para que nossa equipe possa atendê-lo.`
  };

  await channel.send({
    content:
      `<@${member.user.id}>\n\n` +
      mensagensModalidade[modalidade] +
      `\n\nAguarde o atendimento da nossa equipe. <@&${ID_CARGO_ADMIN}>`,
    allowedMentions: {
      users: [member.user.id],
      roles: [ID_CARGO_ADMIN]
    }
  });

  await registrarLogTicket(
    guild,
    channel.id,
    nomeCanal,
    `<@${member.id}>`,
    `🟢 Ticket criado pelo cliente (Categoria: **${modalidade}**).`,
    0xff0033
  );

  audit(member.user.tag, 'ticket_create', channel.id, { modalidade });

  return interaction.reply({
    content: `✅ Ticket criado: ${channel}`,
    ephemeral: true
  });
});

// ============================================================
// ENCERRAMENTO SEGURO
// ============================================================

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    logConsole('SYSTEM', `Recebido sinal ${sig}. Salvando banco e encerrando...`);
    try {
      syncDB();
      saveDB(true);
    } finally {
      process.exit(0);
    }
  });
}

// ============================================================
// TRATAMENTO GLOBAL DE ERROS
// ============================================================

client.on('error', error => {
  logErro('CLIENT_ERROR', 'Erro no cliente Discord:', error);
});

process.on('unhandledRejection', reason => {
  logErro('UNHANDLED_REJECTION', 'Promise rejeitada não tratada:', reason);
});

client.login(process.env.DISCORD_TOKEN);