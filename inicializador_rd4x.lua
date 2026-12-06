-- RD4X LAUNCHER | Minimal Edition
-- Interface reconstruida; logica, identificacao e URLs originais preservadas.

local Players            = game:GetService("Players")
local TweenService       = game:GetService("TweenService")
local MarketplaceService = game:GetService("MarketplaceService")
local SoundService       = game:GetService("SoundService")
local Debris             = game:GetService("Debris")
local HttpService        = game:GetService("HttpService")

local player    = Players.LocalPlayer
local playerGui = player:WaitForChild("PlayerGui")

local LOGO_ID    = "109276734890323"
local MUSICA     = "rbxassetid://116105996777798"
local SOM_CLICK  = "rbxassetid://84960553590734"
local TEMPO_LOAD = 3.5

-- Paleta neutra com vinho discreto
local FUNDO       = Color3.fromRGB(15, 15, 18)
local SUPERFICIE  = Color3.fromRGB(24, 24, 29)
local SUPERFICIE2 = Color3.fromRGB(31, 31, 37)
local BORDA       = Color3.fromRGB(48, 47, 54)
local TEXTO       = Color3.fromRGB(235, 233, 236)
local CINZA       = Color3.fromRGB(145, 143, 151)
local DESTAQUE    = Color3.fromRGB(126, 43, 62)
local DESTAQUE2   = Color3.fromRGB(91, 31, 45)
local VERDE       = Color3.fromRGB(91, 166, 119)

local URL_BROOKHAVEN   = "https://raw.githubusercontent.com/lhbzk/Loser/refs/heads/main/rd4x_hubScp.lua"
local URL_PASS_EXPLODE = "https://raw.githubusercontent.com/lhbzk/rd4x-server/refs/heads/main/rd4x_bomb.lua"
local API_URL_LAUNCHER = _G.RD4X_API_URL or "https://utfmsursyd.apps.bot-hosting.cloud"

local function reqHttpLauncher(opcoes)
    local reqFn = (syn and syn.request)
        or (http and http.request)
        or http_request
        or request

    if reqFn then
        local ok, resp = pcall(reqFn, opcoes)
        if ok and resp then
            return true, resp.Body, resp.StatusCode
        end
        return false, nil, nil
    end

    if opcoes.Method == "GET" then
        local ok, body = pcall(function()
            return game:HttpGet(opcoes.Url)
        end)
        if ok and body then
            return true, body, 200
        end
    end

    return false, nil, nil
end

local function registrarBloqueioLauncher(segundosRestantes, unixAlvo)
    local agoraClock = os.clock()
    local agoraUnix = os.time()
    local restante = 0

    if type(unixAlvo) == "number" and unixAlvo > 0 then
        restante = math.max(0, unixAlvo - agoraUnix)
    elseif type(segundosRestantes) == "number" and segundosRestantes > 0 then
        restante = segundosRestantes
    end

    if restante > 0 then
        local novoClock = agoraClock + restante
        local novoUnix = agoraUnix + restante
        _G.RD4X_BloqueioBrookhavenEndClock = math.max(tonumber(_G.RD4X_BloqueioBrookhavenEndClock) or 0, novoClock)
        _G.RD4X_BloqueioBrookhavenEndUnix = math.max(tonumber(_G.RD4X_BloqueioBrookhavenEndUnix) or 0, novoUnix)
        _G.RD4X_BloqueioBrookhavenAte = _G.RD4X_BloqueioBrookhavenEndClock
    end
end

local function verificarBloqueioBrookhavenAtivo()
    local agoraClock = os.clock()
    local agoraUnix = os.time()
    local restClock = (tonumber(_G.RD4X_BloqueioBrookhavenEndClock) or tonumber(_G.RD4X_BloqueioBrookhavenAte) or 0) - agoraClock
    local restUnix = (tonumber(_G.RD4X_BloqueioBrookhavenEndUnix) or 0) - agoraUnix
    local maior = math.max(0, restClock, restUnix)
    if maior > 0 then
        return true, math.ceil(maior)
    end
    return false, 0
end

local function consultarBloqueioNaApi()
    local url = string.format(
        "%s/api/v2/sync?userId=%s&nick=%s",
        API_URL_LAUNCHER,
        HttpService:UrlEncode(tostring(player.UserId)),
        HttpService:UrlEncode(tostring(player.Name))
    )

    local ok, body = reqHttpLauncher({
        Url = url,
        Method = "GET",
        Headers = { ["Accept"] = "application/json" }
    })

    if not ok or not body or body == "" then
        return verificarBloqueioBrookhavenAtivo()
    end

    local okJson, parsed = pcall(function()
        return HttpService:JSONDecode(body)
    end)

    if okJson and type(parsed) == "table" and parsed.success and type(parsed.data) == "table" then
        local data = parsed.data

        local lockObj = data.updateLock or data.lock or data.maintenanceLock
        if type(lockObj) == "table" then
            local active = lockObj.active
            if active == nil then active = true end
            if active then
                local rem = tonumber(lockObj.remainingSeconds or lockObj.secondsLeft or lockObj.duration)
                local untilUnix = tonumber(lockObj.untilUnix or lockObj.expiresAt or lockObj.lockedUntil)
                registrarBloqueioLauncher(rem, untilUnix)
            end
        end

        local gm = data.globalMessage
        if type(gm) == "table" and tostring(gm.id or ""):sub(1, 10) == "CD_UPDATE_" then
            local duracao = tonumber(gm.duration) or 6
            local lockSec = tonumber(gm.lockDuration or gm.blockSeconds) or 15
            local createdUnix = tonumber(gm.createdAtUnix or gm.timestamp or gm.createdAt)
            local untilUnix = tonumber(gm.untilUnix or gm.expiresAt or gm.lockedUntil)

            if untilUnix and untilUnix > 0 then
                registrarBloqueioLauncher(nil, untilUnix)
            elseif createdUnix and createdUnix > 0 then
                local fimEstimado = createdUnix + duracao + lockSec
                if fimEstimado > os.time() then
                    registrarBloqueioLauncher(nil, fimEstimado)
                end
            end
        end
    end

    return verificarBloqueioBrookhavenAtivo()
end

-- Limpeza de execucoes anteriores
for _, nome in ipairs({ "RD4X_Loading", "RD4X_Launcher", "RD4X_Hub" }) do
    local anterior = playerGui:FindFirstChild(nome)
    if anterior then anterior:Destroy() end
end

local function criar(classe, props, pai)
    local inst = Instance.new(classe)
    local parent = pai
    for k, v in pairs(props or {}) do
        if k == "Parent" then
            parent = parent or v
        else
            inst[k] = v
        end
    end
    inst.Parent = parent
    return inst
end

local function animar(inst, tempo, props, estilo, direcao)
    local info = TweenInfo.new(
        tempo,
        estilo or Enum.EasingStyle.Quart,
        direcao or Enum.EasingDirection.Out
    )
    local tw = TweenService:Create(inst, info, props)
    tw:Play()
    return tw
end

local function tocarSom(id, volume)
    pcall(function()
        local s = Instance.new("Sound")
        s.SoundId = id
        s.Volume = volume or 0.4
        s.Parent = SoundService
        s:Play()
        Debris:AddItem(s, 5)
    end)
end

-- Musica de fundo persistente entre telas
local musicaFundo = criar("Sound", {
    Name = "RD4X_BgMusic",
    SoundId = MUSICA,
    Volume = 0.22,
    Looped = true,
    Parent = SoundService
})
pcall(function() musicaFundo:Play() end)

local function pararMusica()
    pcall(function()
        local tw = animar(musicaFundo, 0.5, { Volume = 0 }, Enum.EasingStyle.Linear)
        tw.Completed:Wait()
        musicaFundo:Stop()
        musicaFundo:Destroy()
    end)
end

-- Nome real do jogo atual
local nomeJogo = "Roblox"
pcall(function()
    local info = MarketplaceService:GetProductInfoAsync(game.PlaceId)
    if info and info.Name and info.Name ~= "" then
        nomeJogo = info.Name
    end
end)

-- Avatar do jogador
local avatarUrl = "rbxthumb://type=AvatarHeadShot&id=" .. tostring(player.UserId) .. "&w=150&h=150"
local logoUrl   = "rbxassetid://" .. LOGO_ID

-- ============================================================================
-- ETAPA 1: TELA DE CARREGAMENTO MINIMALISTA
-- ============================================================================
local loadGui = criar("ScreenGui", {
    Name = "RD4X_Loading",
    ResetOnSpawn = false,
    IgnoreGuiInset = true,
    DisplayOrder = 100,
    Parent = playerGui
})

local loadFundo = criar("Frame", {
    Size = UDim2.fromScale(1, 1),
    BackgroundColor3 = FUNDO,
    BorderSizePixel = 0,
    Parent = loadGui
})

local loadCard = criar("Frame", {
    AnchorPoint = Vector2.new(0.5, 0.5),
    Position = UDim2.fromScale(0.5, 0.52),
    Size = UDim2.fromOffset(320, 210),
    BackgroundColor3 = SUPERFICIE,
    BackgroundTransparency = 1,
    BorderSizePixel = 0,
    Parent = loadFundo
})
criar("UICorner", { CornerRadius = UDim.new(0, 12), Parent = loadCard })
criar("UIStroke", { Color = BORDA, Thickness = 1, Parent = loadCard })

local loadLogo = criar("ImageLabel", {
    AnchorPoint = Vector2.new(0.5, 0),
    Position = UDim2.new(0.5, 0, 0, 28),
    Size = UDim2.fromOffset(54, 54),
    BackgroundColor3 = SUPERFICIE2,
    Image = logoUrl,
    ImageTransparency = 1,
    BorderSizePixel = 0,
    Parent = loadCard
})
criar("UICorner", { CornerRadius = UDim.new(1, 0), Parent = loadLogo })
criar("UIStroke", { Color = DESTAQUE, Thickness = 1.5, Parent = loadLogo })

local loadTitulo = criar("TextLabel", {
    Position = UDim2.new(0, 16, 0, 92),
    Size = UDim2.new(1, -32, 0, 22),
    BackgroundTransparency = 1,
    Font = Enum.Font.GothamBold,
    Text = "RD4X LAUNCHER",
    TextColor3 = TEXTO,
    TextTransparency = 1,
    TextSize = 15,
    Parent = loadCard
})

local loadStatus = criar("TextLabel", {
    Position = UDim2.new(0, 16, 0, 116),
    Size = UDim2.new(1, -32, 0, 18),
    BackgroundTransparency = 1,
    Font = Enum.Font.Gotham,
    Text = "Iniciando...",
    TextColor3 = CINZA,
    TextTransparency = 1,
    TextSize = 11,
    Parent = loadCard
})

local barraTrilho = criar("Frame", {
    AnchorPoint = Vector2.new(0.5, 0),
    Position = UDim2.new(0.5, 0, 0, 152),
    Size = UDim2.new(1, -48, 0, 6),
    BackgroundColor3 = SUPERFICIE2,
    BorderSizePixel = 0,
    Parent = loadCard
})
criar("UICorner", { CornerRadius = UDim.new(1, 0), Parent = barraTrilho })

local barraPreenchimento = criar("Frame", {
    Size = UDim2.new(0, 0, 1, 0),
    BackgroundColor3 = DESTAQUE,
    BorderSizePixel = 0,
    Parent = barraTrilho
})
criar("UICorner", { CornerRadius = UDim.new(1, 0), Parent = barraPreenchimento })

local loadPorcentagem = criar("TextLabel", {
    Position = UDim2.new(0, 16, 0, 166),
    Size = UDim2.new(1, -32, 0, 16),
    BackgroundTransparency = 1,
    Font = Enum.Font.GothamMedium,
    Text = "0%",
    TextColor3 = CINZA,
    TextTransparency = 1,
    TextSize = 11,
    Parent = loadCard
})

animar(loadCard, 0.45, { BackgroundTransparency = 0, Position = UDim2.fromScale(0.5, 0.5) })
animar(loadLogo, 0.45, { ImageTransparency = 0 })
animar(loadTitulo, 0.45, { TextTransparency = 0 })
animar(loadStatus, 0.45, { TextTransparency = 0 })
animar(loadPorcentagem, 0.45, { TextTransparency = 0 })

local mensagens = {
    { 0.15, "Verificando ambiente..." },
    { 0.45, "Carregando modulos..." },
    { 0.75, "Preparando interface..." },
    { 0.95, "Quase pronto..." }
}

local tempoDecorrido = 0
while tempoDecorrido < TEMPO_LOAD do
    local dt = task.wait()
    tempoDecorrido = tempoDecorrido + dt
    local progresso = math.clamp(tempoDecorrido / TEMPO_LOAD, 0, 1)

    barraPreenchimento.Size = UDim2.new(progresso, 0, 1, 0)
    loadPorcentagem.Text = tostring(math.floor(progresso * 100)) .. "%"

    for _, item in ipairs(mensagens) do
        if progresso >= item[1] then
            loadStatus.Text = item[2]
        end
    end
end

barraPreenchimento.Size = UDim2.new(1, 0, 1, 0)
loadPorcentagem.Text = "100%"
loadStatus.Text = "Pronto"
task.wait(0.25)

animar(loadFundo, 0.35, { BackgroundTransparency = 1 })
for _, desc in ipairs(loadCard:GetDescendants()) do
    if desc:IsA("TextLabel") then
        animar(desc, 0.25, { TextTransparency = 1 })
    elseif desc:IsA("ImageLabel") then
        animar(desc, 0.25, { ImageTransparency = 1 })
    elseif desc:IsA("Frame") then
        animar(desc, 0.25, { BackgroundTransparency = 1 })
    end
end
animar(loadCard, 0.3, { BackgroundTransparency = 1, Position = UDim2.fromScale(0.5, 0.48) }).Completed:Wait()
loadGui:Destroy()

-- ============================================================================
-- ETAPA 2: LAUNCHER PRINCIPAL
-- ============================================================================
local launcherGui = criar("ScreenGui", {
    Name = "RD4X_Launcher",
    ResetOnSpawn = false,
    IgnoreGuiInset = true,
    DisplayOrder = 100,
    Parent = playerGui
})

local mainFundo = criar("Frame", {
    Size = UDim2.fromScale(1, 1),
    BackgroundColor3 = FUNDO,
    BackgroundTransparency = 1,
    BorderSizePixel = 0,
    Parent = launcherGui
})
animar(mainFundo, 0.4, { BackgroundTransparency = 0 })

local janela = criar("Frame", {
    AnchorPoint = Vector2.new(0.5, 0.5),
    Position = UDim2.fromScale(0.5, 0.52),
    Size = UDim2.fromOffset(480, 310),
    BackgroundColor3 = SUPERFICIE,
    BackgroundTransparency = 1,
    BorderSizePixel = 0,
    Parent = mainFundo
})
criar("UICorner", { CornerRadius = UDim.new(0, 14), Parent = janela })
criar("UIStroke", { Color = BORDA, Thickness = 1, Parent = janela })

local constraint = criar("UISizeConstraint", {
    MaxSize = Vector2.new(520, 340),
    MinSize = Vector2.new(300, 260),
    Parent = janela
})
local _ = constraint

-- Cabecalho minimalista
local cabecalho = criar("Frame", {
    Size = UDim2.new(1, 0, 0, 56),
    BackgroundTransparency = 1,
    Parent = janela
})

local cabLogo = criar("ImageLabel", {
    AnchorPoint = Vector2.new(0, 0.5),
    Position = UDim2.new(0, 18, 0.5, 0),
    Size = UDim2.fromOffset(32, 32),
    BackgroundColor3 = SUPERFICIE2,
    Image = logoUrl,
    BorderSizePixel = 0,
    Parent = cabecalho
})
criar("UICorner", { CornerRadius = UDim.new(1, 0), Parent = cabLogo })
criar("UIStroke", { Color = BORDA, Thickness = 1, Parent = cabLogo })

criar("TextLabel", {
    Position = UDim2.new(0, 58, 0, 11),
    Size = UDim2.new(1, -140, 0, 18),
    BackgroundTransparency = 1,
    Font = Enum.Font.GothamBold,
    Text = "RD4X",
    TextColor3 = TEXTO,
    TextSize = 14,
    TextXAlignment = Enum.TextXAlignment.Left,
    Parent = cabecalho
})

criar("TextLabel", {
    Position = UDim2.new(0, 58, 0, 29),
    Size = UDim2.new(1, -140, 0, 15),
    BackgroundTransparency = 1,
    Font = Enum.Font.Gotham,
    Text = "Selecione um script",
    TextColor3 = CINZA,
    TextSize = 11,
    TextXAlignment = Enum.TextXAlignment.Left,
    Parent = cabecalho
})

-- Badge do jogador no canto superior direito
local chipJogador = criar("Frame", {
    AnchorPoint = Vector2.new(1, 0.5),
    Position = UDim2.new(1, -18, 0.5, 0),
    Size = UDim2.fromOffset(118, 28),
    BackgroundColor3 = SUPERFICIE2,
    BorderSizePixel = 0,
    Parent = cabecalho
})
criar("UICorner", { CornerRadius = UDim.new(1, 0), Parent = chipJogador })
criar("UIStroke", { Color = BORDA, Thickness = 1, Parent = chipJogador })

local avatarImg = criar("ImageLabel", {
    AnchorPoint = Vector2.new(0, 0.5),
    Position = UDim2.new(0, 4, 0.5, 0),
    Size = UDim2.fromOffset(20, 20),
    BackgroundColor3 = FUNDO,
    Image = avatarUrl,
    BorderSizePixel = 0,
    Parent = chipJogador
})
criar("UICorner", { CornerRadius = UDim.new(1, 0), Parent = avatarImg })

criar("TextLabel", {
    Position = UDim2.new(0, 28, 0, 0),
    Size = UDim2.new(1, -34, 1, 0),
    BackgroundTransparency = 1,
    Font = Enum.Font.GothamMedium,
    Text = player.DisplayName,
    TextColor3 = TEXTO,
    TextSize = 10,
    TextTruncate = Enum.TextTruncate.AtEnd,
    TextXAlignment = Enum.TextXAlignment.Left,
    Parent = chipJogador
})

-- Linha divisoria
criar("Frame", {
    Position = UDim2.new(0, 18, 0, 56),
    Size = UDim2.new(1, -36, 0, 1),
    BackgroundColor3 = BORDA,
    BorderSizePixel = 0,
    Parent = janela
})

-- Area de opcoes
local listaOpcoes = criar("Frame", {
    Position = UDim2.new(0, 18, 0, 70),
    Size = UDim2.new(1, -36, 1, -118),
    BackgroundTransparency = 1,
    Parent = janela
})

local layoutLista = criar("UIListLayout", {
    Padding = UDim.new(0, 10),
    FillDirection = Enum.FillDirection.Vertical,
    Parent = listaOpcoes
})
local _ = layoutLista

local function criarCartaoScript(titulo, subtitulo, destaqueVinho, aoClicar)
    local cartao = criar("TextButton", {
        Size = UDim2.new(1, 0, 0, 86),
        BackgroundColor3 = SUPERFICIE2,
        AutoButtonColor = false,
        Text = "",
        BorderSizePixel = 0,
        Parent = listaOpcoes
    })
    criar("UICorner", { CornerRadius = UDim.new(0, 10), Parent = cartao })

    local stroke = criar("UIStroke", {
        Color = destaqueVinho and DESTAQUE2 or BORDA,
        Thickness = 1,
        Parent = cartao
    })

    local indicador = criar("Frame", {
        AnchorPoint = Vector2.new(0, 0.5),
        Position = UDim2.new(0, 14, 0.5, 0),
        Size = UDim2.fromOffset(4, 42),
        BackgroundColor3 = destaqueVinho and DESTAQUE or CINZA,
        BorderSizePixel = 0,
        Parent = cartao
    })
    criar("UICorner", { CornerRadius = UDim.new(1, 0), Parent = indicador })

    criar("TextLabel", {
        Position = UDim2.new(0, 28, 0, 18),
        Size = UDim2.new(1, -110, 0, 22),
        BackgroundTransparency = 1,
        Font = Enum.Font.GothamBold,
        Text = titulo,
        TextColor3 = TEXTO,
        TextSize = 15,
        TextXAlignment = Enum.TextXAlignment.Left,
        Parent = cartao
    })

    criar("TextLabel", {
        Position = UDim2.new(0, 28, 0, 42),
        Size = UDim2.new(1, -110, 0, 20),
        BackgroundTransparency = 1,
        Font = Enum.Font.Gotham,
        Text = subtitulo,
        TextColor3 = CINZA,
        TextSize = 12,
        TextTruncate = Enum.TextTruncate.AtEnd,
        TextXAlignment = Enum.TextXAlignment.Left,
        Parent = cartao
    })

    local acaoPill = criar("Frame", {
        AnchorPoint = Vector2.new(1, 0.5),
        Position = UDim2.new(1, -16, 0.5, 0),
        Size = UDim2.fromOffset(74, 30),
        BackgroundColor3 = destaqueVinho and DESTAQUE or FUNDO,
        BorderSizePixel = 0,
        Parent = cartao
    })
    criar("UICorner", { CornerRadius = UDim.new(0, 7), Parent = acaoPill })
    criar("UIStroke", {
        Color = destaqueVinho and DESTAQUE or BORDA,
        Thickness = 1,
        Parent = acaoPill
    })

    criar("TextLabel", {
        Size = UDim2.fromScale(1, 1),
        BackgroundTransparency = 1,
        Font = Enum.Font.GothamBold,
        Text = "Executar",
        TextColor3 = TEXTO,
        TextSize = 11,
        Parent = acaoPill
    })

    cartao.MouseEnter:Connect(function()
        animar(cartao, 0.18, { BackgroundColor3 = Color3.fromRGB(37, 37, 44) })
        animar(stroke, 0.18, { Color = DESTAQUE })
    end)

    cartao.MouseLeave:Connect(function()
        animar(cartao, 0.18, { BackgroundColor3 = SUPERFICIE2 })
        animar(stroke, 0.18, { Color = destaqueVinho and DESTAQUE2 or BORDA })
    end)

    cartao.MouseButton1Click:Connect(function()
        tocarSom(SOM_CLICK, 0.45)
        aoClicar(cartao, acaoPill)
    end)

    return cartao
end

-- Rodape com jogo atual e botao fechar
local rodape = criar("Frame", {
    AnchorPoint = Vector2.new(0, 1),
    Position = UDim2.new(0, 18, 1, -12),
    Size = UDim2.new(1, -36, 0, 28),
    BackgroundTransparency = 1,
    Parent = janela
})

local statusRodape = criar("TextLabel", {
    AnchorPoint = Vector2.new(0, 0.5),
    Position = UDim2.new(0, 0, 0.5, 0),
    Size = UDim2.new(1, -84, 1, 0),
    BackgroundTransparency = 1,
    Font = Enum.Font.Gotham,
    Text = "Jogo: " .. nomeJogo,
    TextColor3 = CINZA,
    TextSize = 11,
    TextTruncate = Enum.TextTruncate.AtEnd,
    TextXAlignment = Enum.TextXAlignment.Left,
    Parent = rodape
})

local btnFechar = criar("TextButton", {
    AnchorPoint = Vector2.new(1, 0.5),
    Position = UDim2.new(1, 0, 0.5, 0),
    Size = UDim2.fromOffset(74, 26),
    BackgroundColor3 = SUPERFICIE2,
    AutoButtonColor = false,
    Font = Enum.Font.GothamMedium,
    Text = "Fechar",
    TextColor3 = CINZA,
    TextSize = 11,
    BorderSizePixel = 0,
    Parent = rodape
})
criar("UICorner", { CornerRadius = UDim.new(0, 6), Parent = btnFechar })
criar("UIStroke", { Color = BORDA, Thickness = 1, Parent = btnFechar })

btnFechar.MouseEnter:Connect(function()
    animar(btnFechar, 0.15, { TextColor3 = TEXTO })
end)
btnFechar.MouseLeave:Connect(function()
    animar(btnFechar, 0.15, { TextColor3 = CINZA })
end)

local executando = false

local function iniciarScript(url, rotulo, pill)
    if executando then return end
    executando = true

    local pillLabel = pill and pill:FindFirstChildOfClass("TextLabel")
    if pillLabel then pillLabel.Text = "..." end
    statusRodape.TextColor3 = CINZA
    statusRodape.Text = "Carregando " .. rotulo .. "..."

    pararMusica()

    animar(janela, 0.3, { BackgroundTransparency = 1, Position = UDim2.fromScale(0.5, 0.48) })
    animar(mainFundo, 0.3, { BackgroundTransparency = 1 }).Completed:Wait()
    launcherGui:Destroy()

    local ok, erro = pcall(function()
        loadstring(game:HttpGet(url))()
    end)

    if not ok then
        warn("[RD4X Launcher] Falha ao carregar " .. rotulo .. ": " .. tostring(erro))
    end
end

local function atualizarEstadoBotaoBrookhaven(cartao, pill, labelAcao)
    if not cartao or not cartao.Parent then return end
    local bloqueado, segRestantes = verificarBloqueioBrookhavenAtivo()
    if bloqueado then
        statusRodape.TextColor3 = Color3.fromRGB(248, 113, 113)
        statusRodape.Text = "Brookhaven bloqueado por atualizacao (" .. tostring(segRestantes) .. "s)"
        if labelAcao then
            labelAcao.Text = tostring(segRestantes) .. "s"
        end
        if pill then
            pill.BackgroundColor3 = DESTAQUE2
        end
    else
        if labelAcao then
            labelAcao.Text = "Executar"
        end
        if pill then
            pill.BackgroundColor3 = DESTAQUE
        end
        if not executando and statusRodape.Text:find("bloqueado") then
            statusRodape.TextColor3 = CINZA
            statusRodape.Text = "Jogo: " .. nomeJogo
        end
    end
end

local cartaoBrookhaven, pillBrookhaven, labelBrookhaven

cartaoBrookhaven = criarCartaoScript(
    "Brookhaven Hub",
    "Script principal para Brookhaven RP",
    true,
    function(_, pill)
        if executando then return end
        local pillLabel = pill and pill:FindFirstChildOfClass("TextLabel")
        if pillLabel then pillLabel.Text = "..." end

        local bloqueado, segRestantes = consultarBloqueioNaApi()
        if bloqueado then
            tocarSom(SOM_CLICK, 0.35)
            statusRodape.TextColor3 = Color3.fromRGB(248, 113, 113)
            statusRodape.Text = "Bloqueado globalmente: aguarde " .. tostring(segRestantes) .. "s..."
            if pillLabel then
                pillLabel.Text = tostring(segRestantes) .. "s"
            end
            return
        end

        iniciarScript(URL_BROOKHAVEN, "Brookhaven Hub", pill)
    end
)

pillBrookhaven = cartaoBrookhaven:FindFirstChild("Frame")
for _, child in ipairs(cartaoBrookhaven:GetChildren()) do
    if child:IsA("Frame") and child.Size.X.Offset == 74 then
        pillBrookhaven = child
        labelBrookhaven = child:FindFirstChildOfClass("TextLabel")
        break
    end
end

task.spawn(function()
    pcall(consultarBloqueioNaApi)
    while launcherGui.Parent and not executando do
        atualizarEstadoBotaoBrookhaven(cartaoBrookhaven, pillBrookhaven, labelBrookhaven)
        task.wait(1)
    end
end)

criarCartaoScript(
    "Pass Explode",
    "Modulo de explosao / acao rapida",
    false,
    function(_, pill)
        iniciarScript(URL_PASS_EXPLODE, "Pass Explode", pill)
    end
)

btnFechar.MouseButton1Click:Connect(function()
    if executando then return end
    executando = true
    tocarSom(SOM_CLICK, 0.35)
    pararMusica()
    animar(janela, 0.25, { BackgroundTransparency = 1, Position = UDim2.fromScale(0.5, 0.52) })
    animar(mainFundo, 0.25, { BackgroundTransparency = 1 }).Completed:Wait()
    launcherGui:Destroy()
end)

-- Animacao de entrada limpa
animar(janela, 0.4, { BackgroundTransparency = 0, Position = UDim2.fromScale(0.5, 0.5) })
statusRodape.TextColor3 = VERDE
statusRodape.Text = "Pronto  •  " .. nomeJogo 
