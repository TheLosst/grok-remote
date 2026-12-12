from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
HTML=(ROOT/"web"/"index.html").read_text(encoding="utf-8")
CSS=(ROOT/"web"/"braid-layout.css").read_text(encoding="utf-8")
SKIN=(ROOT/"web"/"grok-archive-skin.css").read_text(encoding="utf-8")
COCK=(ROOT/"web"/"cockpit-features.js").read_text(encoding="utf-8")
SRV=(ROOT/"server.py").read_text(encoding="utf-8")

def test_session_bar_has_model_effort_ctx():
    assert 'id="sessionBar"' in HTML
    assert 'id="lbModel"' in HTML
    assert 'id="lbEffort"' in HTML
    assert 'id="ctxMeter"' in HTML
    assert HTML.count('id="ctxMeter"')==1
    assert HTML.count('id="lbEffort"')==1
    bar=HTML[HTML.find('id="sessionBar"'):HTML.find('class="composer"')]
    assert 'id="lbModel"' in bar and 'id="lbEffort"' in bar and 'id="ctxMeter"' in bar

def test_subscription_model_picker():
    assert 'id="modelSheet"' in HTML
    assert "function openModelSheet" in HTML
    assert "async function loadModelCatalog" in HTML
    assert 'fetch("/api/models"' in HTML
    assert "def read_models_catalog" in SRV
    assert 'app.router.add_get("/api/models",models_list)' in SRV
    assert 'app.router.add_post("/api/models",models_set)' in SRV
    assert "models_cache.json" in SRV
    assert "openModelSheet()" in HTML
    assert "openModelMenu" not in HTML

def test_new_chat_picks_cwd():
    assert 'id="newSessSheet"' in HTML
    assert 'id="newSessCwd"' in HTML
    assert "function openNewSessSheet" in HTML
    assert 'document.getElementById("newSess").onclick=()=>openNewSessSheet()' in HTML
    assert "GET /api/fs/browse" in (ROOT/"architecture_map.md").read_text(encoding="utf-8") or "fs_browse" in SRV
    assert "async def fs_browse" in SRV
    assert 'app.router.add_get("/api/fs/browse",fs_browse)' in SRV

def test_slash_menu_not_footer_clipped():
    css=HTML[HTML.find(".slash-menu{"):HTML.find(".slash-menu.on")]
    assert "max-height:min(50vh,420px)" in css
    assert "white-space:normal" in HTML[HTML.find(".slash-item span"):HTML.find(".session-bar")]
    assert "anchor:box" in COCK
    assert "slash-menu" in HTML[HTML.find("function placeFixedMenu"):HTML.find("function protectMath")]

def test_ultrawide_chat_and_agents():
    assert "--archive-content-max: 100%" in SKIN
    assert "min(100%, 1680px)" not in SKIN
    assert "clamp(420px,30vw,760px)" in HTML.replace(" ","")
    assert "clamp(420px,30vw,760px)" in CSS.replace(" ","")
    assert "min(300px,34vw)" not in CSS.replace(" ","")
    assert "max-width:min(100%,1480px)" not in CSS.replace("\n","")
    assert "max-width:min(88%,1100px)" not in CSS.replace("\n","")
    assert "max-width:min(72%,100%)" in CSS.replace(" ","")
    compact=HTML.replace(" ","")
    assert "main#feed>*{max-width:1040px;margin-left:auto" not in compact
    assert "main#feed>*{max-width:100%;margin-left:0" in compact
    assert "max-width:min(100%,1040px)" not in CSS.replace(" ","")
    assert "max-width:min(100%,1120px)" not in CSS.replace(" ","")

def test_composer_sits_in_chat_column():
    stage=HTML[HTML.find('<div id="chatStage">'):HTML.find('<div id="rxPop"')]
    assert '<footer id="foot"' in stage
    assert stage.find('<footer id="foot"') < stage.find('id="horizonLoad"')
    assert 'grid-template-areas:"side main"' in HTML
    assert 'grid-template-areas:"side main" "side foot"' not in HTML
    assert 'grid-template-areas:"top top" "feed agents"' in HTML
    assert "display:contents" in HTML[HTML.find("body.desktop #chatStage .chat-mid"):HTML.find("body.desktop #chatStage main#feed")]
    assert "grid-area:agents" in HTML
    assert "grid-area:foot" in HTML
    assert 'grid-template-areas:"side main"!important' in CSS
    assert 'grid-template-areas:"top top" "feed agents"' in CSS
    assert "display:contents!important" in CSS

def test_grok_app_theme_default():
    assert 'DEFAULT_VARIANT="grok"' in HTML
    assert 'if(!variant||variant==="prayer")variant="grok";' in HTML
    assert "grok_remote_skin_v" in HTML
    assert "--bg:#1a1a1a" in (ROOT/"web"/"theme-tokens.css").read_text(encoding="utf-8")
    assert "pill composer" in SKIN or "unbubbled replies" in SKIN
    assert "button.send::after" in SKIN
    assert "textarea#box:focus-visible" in SKIN
    assert "Composer chrome stays on the pill" in SKIN
    assert "composer.tall" in SKIN
    assert "align-items: center !important" in SKIN
    fn=HTML[HTML.find("function ensurePreviewUrl"):HTML.find("function addFiles")]
    assert "function openPendingPreview" in fn
    assert "att-prev-pending" in fn
    assert "createObjectURL" in fn
    assert "function paintAttachBar" in fn

def test_open_chat_keeps_its_folder():
    fn=HTML[HTML.find("function classifySessions"):HTML.find("function paintSessScopeChips")]
    assert 'if(org==="Chats")primary.push(s)' in fn
    assert "String(s.sessionId)===String(want)" not in fn
    assert "wantOrigin" in HTML
    assert "foldedCount" in HTML
    assert 'aria-current","true"' in HTML
    assert "inset 2px 0 0 #f3f3f3" in SKIN

def test_compact_updates_context_and_current_model():
    assert "auto_compact_completed" in HTML
    assert "noteCompact" in HTML
    assert "beginCompactStatus" in HTML
    assert "finishCompactFlight" in HTML
    assert "compact-status" in HTML
    assert 'chip("compacting…")' not in HTML
    assert "Math.max(S.ctx.used" not in COCK
    assert "function noteCompact" in COCK
    assert "function beginCompactStatus" in COCK
    assert "function settleCompactStatus" in COCK
    assert "Compacting context" in COCK
    assert "Compacted · " in COCK
    note=COCK[COCK.find("function noteCompact"):COCK.find("function paintBudget")]
    assert "settleCompactStatus" in note
    assert "chip(" not in note
    assert "currentModelId" in COCK
    assert "contextSource" in COCK
    assert "Also used:" in COCK
    assert "Ask agent to compact" not in COCK
    assert "Compact this session: summarize durable decisions" not in COCK
    assert "def reconcile_context_used" in SRV
    assert "def session_context_snapshot" in SRV
    assert '"currentModelId"' in SRV

def test_native_grok_serve():
    assert "def find_grok_serve():" in SRV
    assert "grok=find_grok_serve()" in SRV
