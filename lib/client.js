/**
 * dsh-bg 浏览器半边（2026-12-19 建）
 *
 * 「背景」插件：给他换 DSH 的背景 —— 纯色渐变（10 套预设 + 自调 6–8 色/角度/流动）、
 * 图片、视频（静音循环），都能调「浓淡」「暗幕」「界面底色」，能一键关。
 *
 * 怎么画：
 *   - 一个固定层 #dsh-bg-layer 挂在 body 尾部（position:fixed; inset:0; z-index:-1; pointer-events:none），
 *     里面按模式放渐变 div / <img> / <video>，上面盖一层暗幕 div；
 *   - 背景开着时往 <head> 注入一张样式表：把 custom.css 里压死不透明的
 *     html body / #root / #app / [data-dsh-app] / main 底色放掉、把旧彩虹叠层(body::before/after)藏掉，
 *     再把 DSH 的背景令牌按「界面底色」换成半透明（沿用 dsh-custom-css 壁纸那一套令牌写法）。
 *   - 关掉时把层删掉、样式表清空 —— 一字不动原来的 custom.css。
 *
 * 面板挂在 设置 → 通用 → 多出来的一行「背景（渐变 / 图片 / 视频）」，点「设置…」弹柜子。
 * 配置存在宿主数据目录的 背景配置.json（POST /dsh-bg/state），浏览器 localStorage 留一份缓存先画后拉。
 */
window.__ModuleLoader__.load({
  id: 'dsh-bg',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    const React = require('react')
    let ReactDOM
    try {
      ReactDOM = require('react-dom')
    } catch {
      ReactDOM = undefined
    }
    const h = React.createElement

    const PLUGIN_ID = 'dsh-bg'
    const API = '/dsh-bg'
    const LAYER_ID = 'dsh-bg-layer'
    const STYLE_ID = 'dsh-bg-active-style'
    const BASE_CSS_TAG = 'dsh-bg/base.css'
    const CACHE_KEY = 'dsh-bg:state:v1'

    const PRESETS = [
      { id: 'aurora', name: '极光', colors: ['#071e2c', '#0b3b4a', '#0f766e', '#4f6ee8', '#7c3aed', '#db2777'], angle: 125, flow: true },
      { id: 'dusk', name: '晚霞', colors: ['#1a0b3d', '#2b1055', '#5e4bb2', '#7597de', '#f6a6b2', '#ffd08a'], angle: 150, flow: true },
      { id: 'sakura', name: '粉橘奶白', colors: ['#ffd0dc', '#ffb3c7', '#ff9f7a', '#ffd6b0', '#ffe9d6', '#fff6ef'], angle: 135, flow: true },
      { id: 'violet', name: '紫蓝', colors: ['#10143a', '#1b1f4b', '#3b2d7e', '#5b3fa8', '#4ecdc4', '#5eead4'], angle: 135, flow: true },
      { id: 'neon', name: '霓虹', colors: ['#12002e', '#3b0a4f', '#e11d74', '#ff5f9e', '#00d4ff', '#7be7ff'], angle: 120, flow: true },
      { id: 'mint', name: '薄荷海', colors: ['#0f3443', '#145a5a', '#34e89e', '#73f0c2', '#8fd3f4', '#d6f7ff'], angle: 140, flow: true },
      { id: 'rainbow', name: '彩虹流', colors: ['#f9a8d4', '#fde68a', '#a7f3d0', '#93c5fd', '#c4b5fd', '#f9a8d4'], angle: 135, flow: true },
      { id: 'ember', name: '炉火', colors: ['#1a0b0b', '#3b1711', '#7c2d12', '#c2401b', '#f59e0b', '#ffd27a'], angle: 160, flow: false },
      { id: 'galaxy', name: '银河', colors: ['#070b24', '#1b2470', '#5b3fa8', '#b06ab3', '#ff8fb1', '#ffe3b3'], angle: 132, flow: true },
      { id: 'ocean', name: '深海', colors: ['#04222f', '#0b4f6c', '#118ab2', '#3fd0c9', '#a8f0d6', '#e9fff8'], angle: 145, flow: true },
    ]
    const MAX_COLORS = 8
    const MIN_COLORS = 2
    const DEFAULT_SLOTS = 6

    function lerpHex(a, b, t) {
      const p = (v) => {
        let c = String(v || '').replace('#', '')
        if (c.length === 3 || c.length === 4) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2]
        if (!/^[0-9a-fA-F]{6}/.test(c)) return [136, 136, 136]
        const n = parseInt(c.slice(0, 6), 16)
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
      }
      const ca = p(a), cb = p(b)
      const u = Math.max(0, Math.min(1, Number(t) || 0))
      const mix = (i) => Math.round(ca[i] + (cb[i] - ca[i]) * u)
      return '#' + [mix(0), mix(1), mix(2)].map((n) => n.toString(16).padStart(2, '0')).join('')
    }
    // 把 2–5 个旧色位平滑展开到 6 色（老预设/老配置视觉不跳变，但直接获得 6 个可编辑色位）
    function expandColors(colors) {
      const src = Array.isArray(colors) ? colors.filter((c) => typeof c === 'string' && 色板.test(c)).slice(0, MAX_COLORS) : []
      if (src.length >= DEFAULT_SLOTS) return src
      if (src.length < 2) return PRESETS[0].colors.slice()
      const out = []
      for (let i = 0; i < DEFAULT_SLOTS; i++) {
        const pos = (i / (DEFAULT_SLOTS - 1)) * (src.length - 1)
        const lo = Math.floor(pos), hi = Math.min(src.length - 1, lo + 1)
        out.push(lerpHex(src[lo], src[hi], pos - lo))
      }
      return out
    }
    const MODES = [
      { id: 'off', name: '关' },
      { id: 'gradient', name: '渐变' },
      { id: 'image', name: '图片' },
      { id: 'video', name: '视频' },
    ]
    const 色板 = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/

    function clamp(n, lo, hi, dft) {
      const v = Number(n)
      if (!Number.isFinite(v)) return dft
      return Math.max(lo, Math.min(hi, v))
    }

    function normalize(raw) {
      const s = raw && typeof raw === 'object' ? raw : {}
      const g = s.gradient && typeof s.gradient === 'object' ? s.gradient : {}
      const 原色 = Array.isArray(g.colors) ? g.colors.filter((c) => typeof c === 'string' && 色板.test(c)).slice(0, MAX_COLORS) : []
      const preset = PRESETS.find((p) => p.id === g.preset)
      const 默认色 = expandColors(preset ? preset.colors : PRESETS[0].colors)
      return {
        mode: s.mode === 'gradient' || s.mode === 'image' || s.mode === 'video' ? s.mode : 'off',
        gradient: {
          preset: preset ? preset.id : 'custom',
          colors: 原色.length >= 2 ? expandColors(原色) : 默认色,
          angle: Math.round(clamp(g.angle, 0, 360, preset ? preset.angle : 135)),
          flow: g.flow !== false,
          // 2026-12-20：渐变流动速度，百分比；100 = 原来的 46 秒一轮，20 更慢、500 更快
          flowSpeed: Math.round(clamp(g.flowSpeed, 20, 500, 100)),
        },
        image: typeof s.image === 'string' ? s.image : '',
        video: typeof s.video === 'string' ? s.video : '',
        opacity: Math.round(clamp(s.opacity, 10, 100, 55)),
        scrim: Math.round(clamp(s.scrim, 0, 85, 30)),
        // 2026-12-20：界面玻璃不透明度，0 = 全透明；为了兼容旧的 0-70 配置，数值含义沿用（26 仍是原来的样子）
        ui: Math.round(clamp(s.ui, 0, 100, 26)),
        // 2026-12-20：图片/视频的位置和缩放（左右 posX、上下 posY 是视口百分比，负=左/上；zoom 是百分比，100 = 原大小）
        posX: Math.round(clamp(s.posX, -100, 100, 0)),
        posY: Math.round(clamp(s.posY, -100, 100, 0)),
        zoom: Math.round(clamp(s.zoom, 20, 300, 100)),
      }
    }

    function loadCache() {
      try {
        const raw = localStorage.getItem(CACHE_KEY)
        if (raw) return JSON.parse(raw)
      } catch {}
      return undefined
    }

    let state = normalize(loadCache())
    let BgVisBound = false
    const listeners = new Set()
    let saveTimer = null

    function emit() {
      for (const l of [...listeners]) {
        try { l() } catch {}
      }
    }
    function subscribe(l) {
      listeners.add(l)
      return () => { listeners.delete(l) }
    }
    function snapshot() { return state }

    function scheduleSave() {
      if (saveTimer !== null) clearTimeout(saveTimer)
      saveTimer = setTimeout(() => {
        saveTimer = null
        api('/state', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(state),
        }).catch(() => {})
      }, 350)
    }

    function setState(next, opts) {
      const prev = state
      state = normalize(next)
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(state)) } catch {}
      paint()
      emit()
      if (!opts || opts.save !== false) {
        scheduleSave()
        const changed = JSON.stringify(prev) !== JSON.stringify(state)
        // 2026-12-24：求 Star 收敛 —— 只在真的把背景用起来（不是关掉）之后才提，而且一辈子至多一次
        if (changed && (!opts || opts.user !== false) && state.mode !== 'off') maybeStarCard()
      }
    }
    function patch(p) { setState({ ...state, ...p }) }
    function patchGradient(p) { setState({ ...state, gradient: { ...state.gradient, ...p } }) }

    async function api(path, init) {
      const r = await fetch(API + path, { credentials: 'same-origin', ...(init || {}) })
      const p = await r.json().catch(() => undefined)
      if (!r.ok || !p || p.ok !== true) throw new Error((p && p.error) || ('http ' + r.status))
      return p
    }

    function mediaUrl(name) {
      return API + '/media?name=' + encodeURIComponent(name)
    }

    function hexA(hex, alpha) {
      let c = String(hex || '').replace('#', '')
      if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2]
      if (c.length === 4) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2]
      if (c.length < 6) return 'rgba(255,255,255,' + alpha + ')'
      const n = parseInt(c.slice(0, 6), 16)
      if (!Number.isFinite(n)) return 'rgba(255,255,255,' + alpha + ')'
      return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha + ')'
    }
    function toHex6(v) {
      let c = String(v || '').replace('#', '')
      if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2]
      if (c.length === 4) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2]
      if (!/^[0-9a-fA-F]{6}$/.test(c)) return '#888888'
      return '#' + c.toLowerCase()
    }

    function interfaceOpacity(amount) {
      // 「界面玻璃」滑块：0 就是全透明；26 → 30%（跟以前一样）；100 封顶 92%（留一点底免得全白看不清字）
      const a = Math.max(0, Math.min(100, Number(amount) || 0))
      if (a <= 0) return 0
      return Math.min(92, Math.round(a * 30 / 26))
    }
    function surfaceOpacity(amount) {
      // 外框/侧栏那层壳：0 → 0%（全透明）；26 → 41%（以前的样子）；100 封顶 92%
      const a = Math.max(0, Math.min(100, Number(amount) || 0))
      if (a <= 0) return 0
      return Math.min(92, Math.round(a * 41 / 26))
    }

    function buildActiveCss(st) {
      const ui = st.ui
      const 底 = interfaceOpacity(ui) // 默认 26 → 30：聊天区留三成底，字看得清，背景也透得出来
      const 壳 = surfaceOpacity(ui) // 默认 26 → 41：外框和侧栏
      const 全透 = 底 <= 0 && 壳 <= 0
      const l1 = 全透 ? 0 : Math.min(92, 底 + 12)
      const l2 = 全透 ? 0 : Math.min(92, 底 + 26)
      const mod = 全透 ? 0 : Math.min(92, 底 + 8)
      // 2026-12-20：输入框 / 气泡 / 新会话按钮这些以前是死的不透明底，也跟着「玻璃」一起透（26 → 100% 保持原样，0 → 全透明）
      const 块 = 全透 ? 0 : Math.min(100, Math.round(ui * 100 / 26))
      return [
        'html body{background:transparent!important}',
        'html body #root,html body #app,html body [data-dsh-app],html body main{background:transparent!important}',
        'html body::before,html body::after{display:none!important}',
        'html body,html body[data-ds-dark-theme]{',
        '--dsw-alias-bg-base:color-mix(in srgb, light-dark(#ffffff,#16181c) ' + 底 + '%,transparent);',
        '--dsw-alias-bg-layer-1:color-mix(in srgb, light-dark(#ffffff,#1c1f24) ' + l1 + '%,transparent);',
        '--dsw-alias-bg-layer-2:color-mix(in srgb, light-dark(#ffffff,#262a31) ' + l2 + '%,transparent);',
        '--dsw-alias-bg-module-platform:color-mix(in srgb, light-dark(#f5f6f7,#1a1d21) ' + mod + '%,transparent);',
        '--dsw-specific-input-major:color-mix(in srgb, light-dark(#ffffff,#2c2c2e) ' + 块 + '%,transparent);',
        '--dsw-specific-bubble:color-mix(in srgb, light-dark(#f4f4f6,#2c2c2e) ' + 块 + '%,transparent);',
        '--dsw-specific-sidebar-nav-item-active:color-mix(in srgb, light-dark(#ececf0,#43454a) ' + 块 + '%,transparent);',
        '--dsw-alias-button-elevated-fill:color-mix(in srgb, light-dark(#ececf0,#43454a) ' + 块 + '%,transparent);',
        '}',
        /* 2026-12-19 23:1x 实测：真界面是 .xxx_frame（外加 ::before 一层不透明底）和 .xxx_sidebarCol（内层 .xxx_quietBars 再来一层）把背景盖死的；
           类名前缀每次构建会变，用 [class*="_frame"] 这种部分匹配，跟着「界面底色」滑块变透明。 */
        'html body #root [class*="_frame"],html body #root [class*="_frame"]::before,html body #root [class*="_sidebarCol"],html body #root [class*="_sidebarCol"] [class*="_root"]{background-color:color-mix(in srgb, light-dark(#f7f8fa,#1b1b1c) ' + 壳 + '%,transparent)!important;}',
        /* 2026-12-20：打开设置页时，把 DSH 设置弹窗整层做实底深色浅字，避免和底下聊天文字重叠。只作用于设置弹层，不影响平时聊天区透明。 */
        'html body div[role="presentation"]:has(> [data-shortcut-modal="settings"]){background:#0a0c12!important;backdrop-filter:none!important}',
        'html body div[role="presentation"]:has(> [data-shortcut-modal="settings"]) > [aria-hidden="true"]{background:#0a0c12!important}',
        'html body div[role="presentation"]:has(> [data-shortcut-modal="settings"]) > [data-shortcut-modal="settings"]{background:#181b22!important;color:#e8e8ee!important;border:1px solid rgba(255,255,255,.14)!important;box-shadow:0 24px 80px rgba(0,0,0,.55)!important;backdrop-filter:none!important;--dsw-alias-bg-base:#181b22!important;--dsw-alias-bg-layer-1:#20242c!important;--dsw-alias-bg-layer-2:#282d37!important;--dsw-alias-bg-module-platform:#1c2027!important;--dsw-specific-input-major:#2a2e38!important;--dsw-specific-bubble:#2a2e38!important;--dsw-specific-sidebar-nav-item-active:#2c313c!important;--dsw-alias-button-elevated-fill:#2c313c!important;--dsw-alias-label-primary:#e8e8ee!important;--dsw-alias-label-secondary:#b8bdc7!important;--dsw-alias-label-tertiary:#9aa0aa!important;--dsw-alias-label-quaternary:#8a90a0!important;--dsw-alias-label-caption:#9aa0aa!important;--dsw-alias-label-dimmed:#8a90a0!important;--dsw-alias-label-primary-dimmed:#b8bdc7!important;text-shadow:none!important}',
        'html body div[role="presentation"]:has(> [data-shortcut-modal="settings"]) > [data-shortcut-modal="settings"] *{text-shadow:none!important}',
        'html body div[role="presentation"]:has(> [data-shortcut-modal="settings"]) [class*="_themeCube"]:has(use[href="#dsw-icon-light-outline-medium"]){color:#0f1115!important}',
      ].join('\n')
    }

    /* ── 页面上的背景层 ─────────────────────────────────────────────────── */

    function ensureLayer() {
      if (!document.body) return null
      let layer = document.getElementById(LAYER_ID)
      if (layer) return layer
      layer = document.createElement('div')
      layer.id = LAYER_ID
      layer.setAttribute('aria-hidden', 'true')
      const grad = document.createElement('div')
      grad.className = 'dshbg-fill dshbg-grad'
      const glow = document.createElement('div')
      glow.className = 'dshbg-glow'
      const img = document.createElement('img')
      img.className = 'dshbg-fill dshbg-img'
      img.alt = ''
      img.draggable = false
      const vid = document.createElement('video')
      vid.className = 'dshbg-fill dshbg-vid'
      vid.muted = true
      vid.defaultMuted = true
      vid.loop = true
      vid.autoplay = true
      vid.playsInline = true
      vid.setAttribute('muted', '')
      vid.setAttribute('playsinline', '')
      vid.setAttribute('loop', '')
      vid.preload = 'auto'
      const scrim = document.createElement('div')
      scrim.className = 'dshbg-scrim'
      layer.appendChild(grad)
      layer.appendChild(glow)
      layer.appendChild(img)
      layer.appendChild(vid)
      layer.appendChild(scrim)
      document.body.appendChild(layer)
      if (!BgVisBound) {
        BgVisBound = true
        try {
          document.addEventListener('visibilitychange', () => {
            try {
              const v = document.querySelector('#' + LAYER_ID + ' video')
              if (!v) return
              if (document.hidden) {
                v.pause()
              } else if (state.mode === 'video' && v.dataset.name) {
                const p = v.play()
                if (p && typeof p.catch === 'function') p.catch(() => {})
              }
            } catch {}
          })
        } catch {}
      }
      return layer
    }

    function paint() {
      if (typeof document === 'undefined') return
      let style = document.getElementById(STYLE_ID)
      if (state.mode === 'off') {
        if (style) style.textContent = ''
        const layer = document.getElementById(LAYER_ID)
        if (layer) layer.remove()
        return
      }
      const layer = ensureLayer()
      if (!layer) return
      if (!style) {
        style = document.createElement('style')
        style.id = STYLE_ID
        style.dataset.plugin = PLUGIN_ID
        document.head.appendChild(style)
      }
      style.textContent = buildActiveCss(state)
      const grad = layer.querySelector('.dshbg-grad')
      const glow = layer.querySelector('.dshbg-glow')
      const img = layer.querySelector('.dshbg-img')
      const vid = layer.querySelector('.dshbg-vid')
      const scrim = layer.querySelector('.dshbg-scrim')
      if (!grad || !glow || !img || !vid || !scrim) return

      let show = state.mode
      if (show === 'image' && state.image === '') show = 'gradient'
      if (show === 'video' && state.video === '') show = 'gradient'
      const isGrad = show === 'gradient'
      const isImg = show === 'image'
      const isVid = show === 'video'

      layer.style.opacity = String(state.opacity / 100)
      scrim.style.background = 'rgba(5,7,14,' + (state.scrim / 100).toFixed(2) + ')'
      grad.style.display = isGrad ? '' : 'none'
      glow.style.display = isGrad ? '' : 'none'
      img.style.display = isImg ? '' : 'none'
      vid.style.display = isVid ? '' : 'none'
      // 2026-12-20：图片/视频的位置和缩放改用布局尺寸（不再用 transform scale，
      // 避免合成层把高清原图按视口大小光栅化后再放大导致发糊）
      const 摆媒体 = (el, 开) => {
        if (!开) {
          el.style.left = ''
          el.style.top = ''
          el.style.width = ''
          el.style.height = ''
          el.style.right = ''
          el.style.bottom = ''
          el.style.transform = ''
          el.style.willChange = ''
          return
        }
        el.style.left = (50 + state.posX) + '%'
        el.style.top = (50 + state.posY) + '%'
        el.style.width = state.zoom + '%'
        el.style.height = state.zoom + '%'
        el.style.right = 'auto'
        el.style.bottom = 'auto'
        el.style.transform = 'translate(-50%, -50%)'
        el.style.willChange = 'auto'
      }
      摆媒体(img, isImg)
      摆媒体(vid, isVid)

      if (isGrad) {
        const g = state.gradient
        const 色 = g.colors.length >= 2 ? g.colors : PRESETS[0].colors
        grad.style.backgroundImage = 'linear-gradient(' + g.angle + 'deg, ' + 色.join(', ') + ')'
        if (g.flow) grad.classList.add('dshbg-flow')
        else grad.classList.remove('dshbg-flow')
        // 2026-12-20：流动速度按百分比缩放周期；100% 保持原来的 46s / 26s
        const 流速 = Math.max(20, Math.min(500, Number(g.flowSpeed) || 100)) / 100
        grad.style.animationDuration = (46 / 流速).toFixed(2) + 's'
        glow.style.animationDuration = (26 / 流速).toFixed(2) + 's'
        glow.style.backgroundImage = 'radial-gradient(38% 42% at 18% 22%, ' + hexA(色[0], 0.55) + ', transparent 70%), radial-gradient(42% 46% at 82% 78%, ' + hexA(色[色.length - 1], 0.45) + ', transparent 72%)'
      }
      if (isImg) {
        if (img.dataset.name !== state.image) {
          img.dataset.name = state.image
          img.src = mediaUrl(state.image)
        }
      } else if (img.dataset.name) {
        img.dataset.name = ''
        img.removeAttribute('src')
      }
      if (isVid) {
        if (vid.dataset.name !== state.video) {
          vid.dataset.name = state.video
          vid.src = mediaUrl(state.video)
          try { vid.load() } catch {}
        }
        if (document.hidden) {
          try { vid.pause() } catch {}
        } else {
          const p = vid.play()
          if (p && typeof p.catch === 'function') p.catch(() => {})
        }
      } else if (vid.dataset.name) {
        vid.dataset.name = ''
        try { vid.pause() } catch {}
        vid.removeAttribute('src')
        try { vid.load() } catch {}
      }
    }

    /* ── 样式 ───────────────────────────────────────────────────────────── */

    const BASE_CSS = [
      '#' + LAYER_ID + '{position:fixed;inset:0;z-index:-1;pointer-events:none;overflow:hidden;background:#0a0a14}',
      '#' + LAYER_ID + ' .dshbg-fill{position:absolute;inset:0;width:100%;height:100%}',
      '#' + LAYER_ID + ' .dshbg-grad{background-size:280% 280%;background-position:50% 50%}',
      '#' + LAYER_ID + ' .dshbg-grad.dshbg-flow{animation:dshbgDrift 46s ease-in-out infinite}',
      '@keyframes dshbgDrift{0%{background-position:0% 35%}25%{background-position:60% 0%}50%{background-position:100% 65%}75%{background-position:40% 100%}100%{background-position:0% 35%}}',
      '#' + LAYER_ID + ' .dshbg-glow{position:absolute;inset:-10%;mix-blend-mode:screen;opacity:.7;filter:blur(34px);animation:dshbgBreath 26s ease-in-out infinite alternate}',
      '@keyframes dshbgBreath{0%{transform:translate3d(-2%,-1%,0) scale(1)}100%{transform:translate3d(2%,2%,0) scale(1.08)}}',
      '#' + LAYER_ID + ' .dshbg-img{object-fit:cover;image-rendering:auto;image-rendering:high-quality}',
      '#' + LAYER_ID + ' .dshbg-vid{object-fit:cover;background:#000}',
      '#' + LAYER_ID + ' .dshbg-scrim{position:absolute;inset:0}',
      '@media (prefers-reduced-motion:reduce){#' + LAYER_ID + ' .dshbg-grad.dshbg-flow,#' + LAYER_ID + ' .dshbg-glow{animation:none}}',
      /* 设置页那一行 */
      '.dshbg_row{border-bottom:.5px solid var(--dsw-alias-border-l2,rgba(128,128,140,.25));display:flex;flex-direction:column;gap:8px;padding:16px 0}',
      '.dshbg_head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}',
      '.dshbg_headText{display:flex;flex-direction:column;gap:2px;min-width:0}',
      '.dshbg_title{color:var(--dsw-alias-label-primary,#e8e8ee);font-size:14px;font-weight:400;line-height:22px}',
      '.dshbg_sub{color:var(--dsw-alias-label-tertiary,#9aa0aa);font-size:12px;line-height:18px}',
      '.dshbg_btn{background:rgba(128,128,140,.18);height:32px;padding:0 12px;border:none;border-radius:var(--dsw-radius-md,8px);color:var(--dsw-alias-label-primary,#e8e8ee);cursor:pointer;font:inherit;font-size:13px;line-height:1;white-space:nowrap}',
      '.dshbg_btn:hover:not(:disabled){background:rgba(128,128,140,.3)}',
      '.dshbg_btn:disabled{opacity:.45;cursor:default}',
      '.dshbg_btn[aria-pressed="true"]{background:var(--dsw-alias-interactive-bg-active,rgba(128,128,140,.34));color:#ffd1dc}',
      '.dshbg_link{border:none;background:transparent;color:#ff9ebc;cursor:pointer;font:inherit;font-size:12px;padding:0 4px;text-decoration:underline}',
      /* 柜子 */
      '.dshbg_overlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(4,6,12,.82);backdrop-filter:blur(6px)}',
      '.dshbg_dialog{box-sizing:border-box;width:min(580px,calc(100vw - 32px));max-height:min(88vh,740px);display:flex;flex-direction:column;border-radius:16px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));background:#1c1f26;color:#e8e8ee;box-shadow:0 20px 60px rgba(0,0,0,.5);overflow:hidden}',
      '.dshbg_dhead{display:flex;align-items:center;gap:8px;padding:14px 16px 8px}',
      '.dshbg_dtitle{font-size:15px;font-weight:600;line-height:22px;margin-right:auto}',
      '.dshbg_dbody{flex:1 1 auto;overflow-y:auto;padding:4px 16px 12px;display:flex;flex-direction:column;gap:16px}',
      '.dshbg_dfoot{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 16px 14px;border-top:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1))}',
      '.dshbg_sec{display:flex;flex-direction:column;gap:8px}',
      '.dshbg_seclabel{font-size:12px;color:var(--dsw-alias-label-tertiary,#9aa0aa)}',
      '.dshbg_seg{display:inline-flex;align-self:flex-start;gap:4px;padding:3px;border-radius:10px;background:rgba(128,128,140,.16)}',
      '.dshbg_presets{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}',
      '.dshbg_preset{position:relative;height:46px;border-radius:10px;border:1.5px solid transparent;cursor:pointer;padding:0;overflow:hidden;color:#fff;font-size:11px;text-shadow:0 1px 4px rgba(0,0,0,.7);display:flex;align-items:flex-end;justify-content:flex-start;background-size:cover}',
      '.dshbg_preset span{padding:3px 6px;position:relative;z-index:1}',
      '.dshbg_preset[aria-pressed="true"]{border-color:#ff9ebc;box-shadow:0 0 0 2px rgba(255,158,188,.25)}',
      '.dshbg_colors{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:12px;color:var(--dsw-alias-label-secondary,#b8bdc7)}',
      '.dshbg_color{width:34px;height:26px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.2));background:transparent;padding:0;cursor:pointer}',
      '.dshbg_slider{display:grid;grid-template-columns:96px 1fr 48px;align-items:center;gap:10px;font-size:12px;color:var(--dsw-alias-label-secondary,#b8bdc7)}',
      '.dshbg_slider input[type=range]{width:100%;accent-color:#ff9ebc}',
      '.dshbg_val{text-align:right;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#9aa0aa)}',
      '.dshbg_mediaRow{display:flex;align-items:center;gap:10px;flex-wrap:wrap}',
      '.dshbg_thumb{width:72px;height:46px;border-radius:8px;object-fit:cover;background:#0a0a14;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.15))}',
      '.dshbg_chips{display:flex;gap:6px;flex-wrap:wrap}',
      '.dshbg_chip{height:26px;padding:0 8px;border-radius:7px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));background:transparent;color:var(--dsw-alias-label-secondary,#b8bdc7);cursor:pointer;font:inherit;font-size:11px;max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dshbg_chip[aria-pressed="true"]{border-color:#ff9ebc;color:#ffd1dc}',
      '.dshbg_err{color:var(--dsw-alias-state-error-primary,#ff7c7c);font-size:12px}',
      '.dshbg_ok{color:var(--dsw-alias-state-success-primary,#79d99a);font-size:12px}',
      '.dshbg_note{font-size:12px;color:var(--dsw-alias-label-tertiary,#9aa0aa);line-height:18px}',
      '.dshbg_check{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary,#b8bdc7);cursor:pointer}',
    ].join('\n')

    function installBaseCss() {
      if (typeof document === 'undefined') return
      if (document.querySelector('style[data-plugin-css=' + JSON.stringify(BASE_CSS_TAG) + ']') !== null) return
      const s = document.createElement('style')
      s.dataset.plugin = PLUGIN_ID
      s.dataset.pluginCss = BASE_CSS_TAG
      s.textContent = BASE_CSS
      document.head.appendChild(s)
    }

    /* ── UI ─────────────────────────────────────────────────────────────── */

    function presetById(id) {
      return PRESETS.find((p) => p.id === id)
    }

    function summary(st) {
      if (st.mode === 'off') return '现在是关 —— 回到原来 custom.css 的样子'
      if (st.mode === 'gradient') {
        const p = presetById(st.gradient.preset)
        return '当前：渐变 · ' + (p ? p.name : '自调') + (st.gradient.flow ? '（会流动 ' + st.gradient.flowSpeed + '%）' : '') + ' · 浓淡 ' + st.opacity + '%'
      }
      if (st.mode === 'image') return '当前：图片 · ' + (st.image || '还没选图（先垫着渐变）') + ' · 浓淡 ' + st.opacity + '%'
      return '当前：视频 · ' + (st.video || '还没选视频（先垫着渐变）') + ' · 浓淡 ' + st.opacity + '%'
    }

    function portal(el) {
      if (!el) return null
      if (ReactDOM && typeof ReactDOM.createPortal === 'function') return ReactDOM.createPortal(el, document.body)
      return el
    }

    function slider(label, value, min, max, step, unit, onChange) {
      return h('label', { className: 'dshbg_slider' },
        h('span', null, label),
        h('input', {
          type: 'range', min, max, step, value,
          onChange: (e) => onChange(Number(e.target.value)),
        }),
        h('span', { className: 'dshbg_val' }, value + unit))
    }

    function 文件大小(n) {
      if (!Number.isFinite(n) || n <= 0) return ''
      if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1) + ' MB'
      return Math.max(1, Math.round(n / 1024)) + ' KB'
    }

    function 图尺寸说明(it) {
      if (!it) return ''
      const 大小 = 文件大小(it.size)
      if (!it.width || !it.height) return '当前文件' + (大小 ? ' · ' + 大小 : '') + '（传上去原样保存、不缩放）'
      const 尺寸 = it.width + '×' + it.height + (大小 ? ' · ' + 大小 : '')
      const 放大 = Math.max(1280 / it.width, 800 / it.height)
      const 倍数 = 放大 >= 2 ? 放大.toFixed(0) : 放大.toFixed(1)
      if (放大 >= 2.5) return '当前图：' + 尺寸 + ' — 太小，铺满窗口约放大 ' + 倍数 + ' 倍会糊；请换高清原图（建议宽度 ≥ 1920）'
      if (放大 >= 1.5) return '当前图：' + 尺寸 + ' — 偏小，铺满窗口约放大 ' + 倍数 + ' 倍，近看可能糊；建议换宽度 ≥ 1920'
      return '当前图：' + 尺寸 + ' — 尺寸够用，想更清晰可换宽度 ≥ 1920 的原图'
    }

    function BgDialog(props) {
      const st = React.useSyncExternalStore(subscribe, snapshot, snapshot)
      const [media, setMedia] = React.useState({ images: [], videos: [] })
      const [busy, setBusy] = React.useState('')
      const [msg, setMsg] = React.useState(null)
      const [weBusy, setWeBusy] = React.useState(false)
      const [weMsg, setWeMsg] = React.useState(null)
      const [egg, setEgg] = React.useState('')
      const fileRef = React.useRef(null)

      const refreshMedia = React.useCallback(() => {
        api('/state').then((p) => {
          setMedia({ images: Array.isArray(p.images) ? p.images : [], videos: Array.isArray(p.videos) ? p.videos : [] })
        }).catch(() => {})
      }, [])

      React.useEffect(() => { refreshMedia() }, [refreshMedia])
      React.useEffect(() => { setEgg(eggRoll()) }, [])

      React.useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') props.onClose() }
        document.addEventListener('keydown', onKey, true)
        return () => document.removeEventListener('keydown', onKey, true)
      }, [props.onClose])

      const pick = (kind) => {
        const el = fileRef.current
        if (!el) return
        el.dataset.kind = kind
        el.accept = kind === 'video' ? 'video/*' : 'image/*'
        el.value = ''
        el.click()
      }

      const onFile = async (ev) => {
        const f = ev.target.files && ev.target.files[0]
        if (!f) return
        const kind = ev.target.dataset.kind === 'video' ? 'video' : 'image'
        setMsg(null)
        setBusy(kind === 'video' ? '正在传视频（大文件要等一会儿）…' : '正在传图…')
        try {
          const r = await fetch(API + '/upload?kind=' + kind, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/octet-stream', 'x-filename': encodeURIComponent(f.name) },
            body: f,
          })
          const p = await r.json().catch(() => undefined)
          if (!r.ok || !p || p.ok !== true) throw new Error((p && p.error) || ('http ' + r.status))
          if (kind === 'video') setState({ ...state, video: p.name, mode: 'video' })
          else setState({ ...state, image: p.name, mode: 'image' })
          refreshMedia()
          const 尺寸 = kind === 'image' && p.width && p.height ? '（' + p.width + '×' + p.height + '）' : ''
          const 偏小 = kind === 'image' && p.width && p.width < 1280 ? '；这张偏小，铺满窗口会糊，建议换高清原图' : ''
          setMsg({ ok: true, text: (kind === 'video' ? '视频换好了：' : '图换好了：') + f.name + 尺寸 + 偏小 })
        } catch (e) {
          setMsg({ ok: false, text: '没传上去：' + String((e && e.message) || e) })
        }
        setBusy('')
      }

      const cols = st.gradient.colors
      const 当前图条 = media.images.find((m) => m.name === st.image) || (st.image ? { name: st.image } : null)
      const setCol = (idx, v) => {
        const next = cols.slice()
        next[idx] = v
        patchGradient({ preset: 'custom', colors: next })
      }
      const addCol = () => {
        if (cols.length >= MAX_COLORS) return
        const seq = cols.concat([toHex6(cols[cols.length - 1])])
        patchGradient({ preset: 'custom', colors: seq })
      }
      const removeCol = () => {
        if (cols.length <= DEFAULT_SLOTS) return
        patchGradient({ preset: 'custom', colors: cols.slice(0, cols.length - 1) })
      }

      const modeGames = h('div', { className: 'dshbg_seg', role: 'group', 'aria-label': '背景模式' },
        MODES.map((m) => h('button', {
          key: m.id,
          type: 'button',
          className: 'dshbg_btn',
          'aria-pressed': st.mode === m.id ? 'true' : 'false',
          onClick: () => patch({ mode: m.id }),
        }, m.name)))

      const gradSection = h('div', { className: 'dshbg_sec' },
        h('div', { className: 'dshbg_seclabel' }, '渐变预设（点一个就换）'),
        h('div', { className: 'dshbg_presets' },
          PRESETS.map((p) => h('button', {
            key: p.id,
            type: 'button',
            className: 'dshbg_preset',
            title: p.name,
            'aria-pressed': st.gradient.preset === p.id ? 'true' : 'false',
            style: { backgroundImage: 'linear-gradient(' + p.angle + 'deg, ' + p.colors.join(', ') + ')' },
            onClick: () => setState({ ...state, mode: 'gradient', gradient: { preset: p.id, colors: p.colors.slice(), angle: p.angle, flow: p.flow, flowSpeed: st.gradient.flowSpeed } }),
          }, h('span', null, p.name)))),
        h('div', { className: 'dshbg_colors' },
          h('span', null, '自己调色（6 色起，最多 8 色）：'),
          cols.map((c, i) => h('input', {
            key: i,
            className: 'dshbg_color',
            type: 'color',
            title: '第 ' + (i + 1) + ' 个色',
            'aria-label': '第 ' + (i + 1) + ' 个颜色',
            value: toHex6(c),
            onChange: (e) => setCol(i, e.target.value),
          })),
          h('button', { type: 'button', className: 'dshbg_btn', title: '加一个颜色（最多 8 个）', disabled: cols.length >= MAX_COLORS, onClick: addCol }, '＋色'),
          h('button', { type: 'button', className: 'dshbg_btn', title: '少一个颜色（最少 6 个）', disabled: cols.length <= DEFAULT_SLOTS, onClick: removeCol }, '－色'),
          h('label', { className: 'dshbg_check' },
            h('input', { type: 'checkbox', checked: st.gradient.flow, onChange: (e) => patchGradient({ flow: e.target.checked }) }),
            '会流动')),
        slider('角度', st.gradient.angle, 0, 360, 5, '°', (v) => patchGradient({ angle: v })),
        slider('流动速度', st.gradient.flowSpeed, 20, 500, 5, '%', (v) => patchGradient({ flowSpeed: v })),
        h('div', { className: 'dshbg_note' }, '每个色块都能单独改；默认 6 色，可加色到 8 个或减回 6 个。100% 是原来的速度；20% 很慢，500% 很快（先勾上「会流动」才看得到变化）。'))

      const mediaSection = st.mode === 'video'
        ? h('div', { className: 'dshbg_sec' },
          h('div', { className: 'dshbg_seclabel' }, '视频背景（静音、循环放，能调淡）'),
          h('div', { className: 'dshbg_mediaRow' },
            st.video ? h('video', { className: 'dshbg_thumb', src: mediaUrl(st.video), muted: true, playsInline: true, preload: 'metadata' }) : null,
            h('button', { type: 'button', className: 'dshbg_btn', disabled: busy !== '', onClick: () => pick('video') }, '选一个视频…'),
            h('span', { className: 'dshbg_note' }, st.video || '还没选视频')),
          media.videos.length > 0 ? h('div', { className: 'dshbg_chips' },
            media.videos.map((v) => h('button', {
              key: v.name, type: 'button', className: 'dshbg_chip', title: v.name,
              'aria-pressed': st.video === v.name ? 'true' : 'false',
              onClick: () => patch({ video: v.name, mode: 'video' }),
            }, v.name))) : null,
          h('div', { className: 'dshbg_note' }, '支持 mp4 / webm / mov / m4v / ogv，最大 300MB。传上去存一份在背景数据目录。'))
        : st.mode === 'image'
          ? h('div', { className: 'dshbg_sec' },
            h('div', { className: 'dshbg_seclabel' }, '图片背景'),
            h('div', { className: 'dshbg_mediaRow' },
              st.image ? h('img', { className: 'dshbg_thumb', src: mediaUrl(st.image), alt: '' }) : null,
              h('button', { type: 'button', className: 'dshbg_btn', disabled: busy !== '', onClick: () => pick('image') }, '选一张图…'),
              h('span', { className: 'dshbg_note' }, st.image || '还没选图')),
            h('div', { className: 'dshbg_note' }, 图尺寸说明(当前图条)),
            media.images.length > 0 ? h('div', { className: 'dshbg_chips' },
              media.images.map((m) => h('button', {
                key: m.name, type: 'button', className: 'dshbg_chip', title: m.name,
                'aria-pressed': st.image === m.name ? 'true' : 'false',
                onClick: () => patch({ image: m.name, mode: 'image' }),
              }, m.name))) : null,
            h('div', { className: 'dshbg_note' }, '支持 png / jpg / webp / gif / avif，最大 300MB。传上去原样保存、不缩放不转码；小图铺满窗口会放大发糊——动图请选高清原 GIF（建议宽度 ≥ 1920），或把原视频转成 mp4 / webm 走「视频」模式。存一份在背景数据目录。'))
          : null

      const posSection = (st.mode === 'image' || st.mode === 'video') ? h('div', { className: 'dshbg_sec' },
        h('div', { className: 'dshbg_seclabel' }, '位置和缩放（图片 / 视频共用）'),
        slider('缩放', st.zoom, 20, 300, 5, '%', (v) => patch({ zoom: v })),
        slider('左右位置', st.posX, -100, 100, 1, '%', (v) => patch({ posX: v })),
        slider('上下位置', st.posY, -100, 100, 1, '%', (v) => patch({ posY: v })),
        h('div', { className: 'dshbg_mediaRow' },
          h('button', { type: 'button', className: 'dshbg_btn', onClick: () => patch({ posX: 0, posY: 0, zoom: 100 }) }, '复位（回正中间、原大小）'),
          h('span', { className: 'dshbg_note' }, '现在：缩放 ' + st.zoom + '% · 左右 ' + st.posX + '% · 上下 ' + st.posY + '%')),
        h('div', { className: 'dshbg_note' }, '左右：负 = 往左，正 = 往右；上下：负 = 往上，正 = 往下；缩放调到 100% 以下会露出四周底色，能看全整张图（最小 20%）。拖一下就生效，自动保存。')) : null

      const sliders = st.mode === 'off' ? null : h('div', { className: 'dshbg_sec' },
        h('div', { className: 'dshbg_seclabel' }, '调一调'),
        slider('背景浓淡', st.opacity, 10, 100, 5, '%', (v) => patch({ opacity: v })),
        slider('暗幕', st.scrim, 0, 85, 5, '%', (v) => patch({ scrim: v })),
        slider('界面玻璃', st.ui, 0, 100, 1, '%', (v) => patch({ ui: v })),
        h('div', { className: 'dshbg_note' }, '「背景浓淡」是整个背景层的不透明度（越低越淡）；「暗幕」是压在上面的一层深色，图太亮就拉高点；「界面玻璃」是界面自己那层底色（26 是原来的样子，拉到 0 就是全透明——外框、侧栏、聊天区、输入框、气泡、新会话按钮全透出背景，字直接压在背景上；越大字越清楚）。打开 DSH 设置页时，遮罩、设置面板、左侧导航和所有设置项会自动变成深色实底、浅色字，不透出底下的聊天文字；这只影响设置页，平时聊天区仍按「界面玻璃」保持全透明（背景设置弹窗本身也始终是实底）。'))

      /* 2026-12-24：导出到 Wallpaper Engine（POST /dsh-bg/we-export） */
      const 导出WE = async () => {
        if (weBusy) return
        setWeMsg(null)
        setWeBusy(true)
        try {
          // 先把当前这份状态落盘（滑块还在 350ms 防抖里也不怕），再让宿主按它导出
          await api('/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(state) })
          const r = await api('/we-export', { method: 'POST' })
          setWeMsg({ ok: true, text: '已导出「' + r.title + '」→ ' + r.dir + (r.note ? '（' + r.note + '）' : '') + '。进 Wallpaper Engine → 本地壁纸，选它。' })
        } catch (e) {
          setWeMsg({ ok: false, text: '没导成：' + String((e && e.message) || e) })
        }
        setWeBusy(false)
      }

      const weSection = h('div', { className: 'dshbg_sec' },
        h('div', { className: 'dshbg_seclabel' }, 'Wallpaper Engine'),
        h('div', { className: 'dshbg_mediaRow' },
          h('button', { type: 'button', className: 'dshbg_btn', disabled: weBusy, onClick: 导出WE }, weBusy ? '正在导出…' : '导出到 Wallpaper Engine'),
          h('span', { className: 'dshbg_note' }, '把现在的背景（渐变 / 图片 / 视频）做成一张本地壁纸，点一次就更新好')),
        weMsg ? h('div', { className: weMsg.ok ? 'dshbg_ok' : 'dshbg_err' }, weMsg.text) : null,
        h('div', { className: 'dshbg_note' }, '导出的是独立网页壁纸（不依赖 DSH），放在 Wallpaper Engine 的 projects\\myprojects\\dsh-bg\\，在「本地壁纸」里叫 “DSH-BG · 渐变 / 图片 / 视频”。'))

      const dialog = h('div', {
        className: 'dshbg_overlay',
        onPointerDown: (e) => { if (e.target === e.currentTarget) props.onClose() },
      },
      h('div', { className: 'dshbg_dialog', role: 'dialog', 'aria-label': '背景设置' },
        h('div', { className: 'dshbg_dhead' },
          h('span', { className: 'dshbg_dtitle' }, '背景设置（渐变 / 图片 / 视频）'),
          h('button', { type: 'button', className: 'dshbg_btn', title: '关闭', onClick: props.onClose }, '✕')),
        h('div', { className: 'dshbg_dbody' },
          h('div', { className: 'dshbg_sec' },
            h('div', { className: 'dshbg_seclabel' }, '背景模式'),
            modeGames),
          st.mode === 'gradient' ? gradSection : null,
          mediaSection,
          posSection,
          busy !== '' ? h('div', { className: 'dshbg_note' }, busy) : null,
          msg ? h('div', { className: msg.ok ? 'dshbg_ok' : 'dshbg_err' }, msg.text) : null,
          sliders,
          weSection,
          egg ? h('div', { className: 'dshbg_note', style: { marginTop: '4px' } },
            egg,
            h('button', {
              type: 'button',
              onClick: () => { eggOff(); setEgg('') },
              style: { marginLeft: '8px', background: 'none', border: 'none', padding: 0, color: 'inherit', font: 'inherit', textDecoration: 'underline', cursor: 'pointer', opacity: 0.7 },
            }, '不再显示')) : null),
        h('div', { className: 'dshbg_dfoot' },
          h('span', { className: 'dshbg_note' }, '改完立刻生效，自动保存，不用重启 DSH'),
          h('button', { type: 'button', className: 'dshbg_btn', onClick: props.onClose }, '好了'))),
      h('input', { ref: fileRef, type: 'file', style: { display: 'none' }, onChange: onFile }))
      return portal(dialog)
    }

    function 试开外观小窗() {
      try {
        if (typeof window === 'undefined' || typeof CustomEvent !== 'function') return false
        const ev = new CustomEvent('dsh-appearance-window:open', { detail: { focus: 'bg' }, cancelable: true })
        window.dispatchEvent(ev)
        return ev.defaultPrevented === true
      } catch { return false }
    }

    function BgRow() {
      const st = React.useSyncExternalStore(subscribe, snapshot, snapshot)
      const [open, setOpen] = React.useState(false)
      const close = React.useCallback(() => setOpen(false), [])
      return h('div', { className: 'dshbg_row' },
        h('div', { className: 'dshbg_head' },
          h('div', { className: 'dshbg_headText' },
            h('div', { className: 'dshbg_title' }, '背景（渐变 / 图片 / 视频）'),
            h('div', { className: 'dshbg_sub' }, summary(st))),
          h('button', { type: 'button', className: 'dshbg_btn', onClick: () => { if (!试开外观小窗()) setOpen(true) } }, '设置…')),
        open ? h(BgDialog, { onClose: close }) : null)
    }

    /* ── 接入 ───────────────────────────────────────────────────────────── */

/* ── 小彩蛋（2026-12-24）──────────────────────────────────────────────
      · 打开背景设置时，同一天最多中一次（1/4 概率）冒一句小话
      · 不弹窗、不发声、不挡输入；点「不再显示」写 localStorage（几个插件共用），以后不再出现
   ────────────────────────────────────────────────────────────────── */
    const EGG_KEY = 'dsh-egg:v1:dsh-bg'
    const EGG_OFF_KEY = 'dsh-egg:v1:off'
    const EGG_LINES = ['今天的背景，是仓鼠拿小刷子一点点刷出来的 🐹']
    function eggToday() {
      const d = new Date()
      return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate()
    }
    function eggRoll() {
      try {
        if (localStorage.getItem(EGG_OFF_KEY)) return ''
        if (localStorage.getItem(EGG_KEY) === eggToday()) return ''
        if (Math.random() >= 0.25) return ''
        localStorage.setItem(EGG_KEY, eggToday())
        return EGG_LINES[Math.floor(Math.random() * EGG_LINES.length)]
      } catch { return '' }
    }
    function eggOff() {
      try { localStorage.setItem(EGG_OFF_KEY, '1') } catch {}
    }

    /* ── 求 Star 小弹窗（2026-12-20）────────────────────────────────────
       · 第一次成功用后弹一次整张仓鼠底图卡片（无实底，淡暗渐变 + 描边阴影保字清楚）
       · 按钮：去 Star / 知道了，不再提醒 / ×；点任一后写入 localStorage，以后不再弹
       · 多个插件同时触发时用 window.__dshStarCards 排队，避免两张卡片叠在一起
    ─────────────────────────────────────────────────────────────────── */
    const STAR_ID = 'dsh-bg'
    const STAR_REPO = 'https://github.com/linstarrain/dsh-bg'
    const STAR_KEY = 'dsh-star-prompt:v1:' + STAR_ID
    const STAR_SHARED_KEY = 'dsh-star-prompt:v1:shared'
    const STAR_GRACE_MS = 2500
    const STAR_START_AT = Date.now()
    let starShownThisSession = false

    function starAlreadyDone() {
      try {
        if (localStorage.getItem(STAR_KEY) || localStorage.getItem(STAR_SHARED_KEY)) return true
        // 兼容旧版：几个插件任意一个点过「不再提醒 / × / 去 Star」后，全部共用同一份不再提醒状态
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i)
          if (k && k.indexOf('dsh-star-prompt:v1:') === 0 && k !== STAR_SHARED_KEY && localStorage.getItem(k)) {
            try { localStorage.setItem(STAR_SHARED_KEY, localStorage.getItem(k)) } catch {}
            return true
          }
        }
        return false
      } catch { return false }
    }
    // 2026-12-24：卡片一亮就算「已经提过」，刷新 / 重启也不会再弹（点过按钮再覆写成 done）
    function starMarkShown() {
      try { if (!localStorage.getItem(STAR_KEY)) localStorage.setItem(STAR_KEY, JSON.stringify({ shown: true, at: new Date().toISOString() })) } catch {}
    }
    function starMarkDone(choice) {
      const data = JSON.stringify({ done: true, choice: choice, at: new Date().toISOString() })
      try {
        localStorage.setItem(STAR_KEY, data)
        localStorage.setItem(STAR_SHARED_KEY, data)
        window.dispatchEvent(new CustomEvent('dsh-star-prompt-done', { detail: { id: STAR_ID, choice: choice } }))
      } catch {}
    }
    function installStarCss() {
      if (typeof document === 'undefined') return
      if (!document.getElementById('dsh-star-prompt-style')) {
        const s = document.createElement('style')
        s.id = 'dsh-star-prompt-style'
        s.dataset.plugin = 'dsh-star-prompt'
        s.textContent = [
          '.dshStar_card{position:fixed!important;right:22px!important;bottom:96px!important;z-index:2147483647!important;box-sizing:border-box!important;width:400px!important;max-width:calc(100vw - 28px)!important;aspect-ratio:1440 / 1066!important;max-height:calc(100vh - 116px)!important;padding:16px!important;border-radius:16px!important;background:transparent!important;background-color:transparent!important;display:flex!important;flex-direction:column!important;justify-content:flex-end!important;overflow:hidden!important;color:#ffffff!important;border:1px solid rgba(255,255,255,.5)!important;box-shadow:0 14px 38px rgba(0,0,0,.42)!important;backdrop-filter:none!important;opacity:1!important;filter:none!important;text-shadow:none!important;font-family:inherit!important;font-size:14px!important;line-height:1.5!important;text-align:left!important;pointer-events:auto!important;visibility:visible!important;transform:none!important;}',
          '.dshStar_card *{box-sizing:border-box!important;text-shadow:none!important;font-family:inherit!important;}',
          '.dshStar_top{display:flex;align-items:flex-start;gap:8px;margin-bottom:4px;}',
          '.dshStar_title{margin:0;flex:1;color:#ffffff!important;font-size:15px!important;font-weight:800!important;line-height:1.45!important;letter-spacing:.1px;text-shadow:0 1px 2px rgba(0,0,0,.95),0 0 5px rgba(0,0,0,.9),0 0 12px rgba(0,0,0,.7)!important;-webkit-text-stroke:.25px rgba(0,0,0,.35);paint-order:stroke fill;}',
          '.dshStar_x{flex:0 0 auto;width:25px!important;height:25px!important;margin:-2px -3px 0 0!important;padding:0!important;border:1px solid rgba(255,255,255,.65)!important;border-radius:8px!important;background:rgba(12,14,22,.7)!important;color:#ffffff!important;font-size:16px!important;line-height:21px!important;cursor:pointer;text-align:center;text-shadow:0 1px 2px rgba(0,0,0,.8)!important;box-shadow:0 2px 8px rgba(0,0,0,.35)!important;}',
          '.dshStar_text{margin:0 0 6px!important;color:#fbfcff!important;font-size:13px!important;font-weight:600!important;line-height:1.5!important;text-shadow:0 1px 2px rgba(0,0,0,.95),0 0 6px rgba(0,0,0,.85)!important;}',
          '.dshStar_repo{display:inline-block;align-self:flex-start;margin:0 0 9px!important;padding:1px 7px!important;border-radius:6px!important;background:rgba(8,10,16,.45)!important;color:#f4f8ff!important;font-size:12px!important;font-weight:600!important;text-decoration:none!important;word-break:break-all;text-shadow:0 1px 2px rgba(0,0,0,.9)!important;}',
          '.dshStar_actions{display:flex;align-items:center;gap:9px;flex-wrap:wrap;width:100%;}',
          '.dshStar_go,.dshStar_ok{display:inline-flex;align-items:center;justify-content:center;min-height:38px!important;padding:8px 15px!important;border-radius:10px!important;font-size:14px!important;font-weight:800!important;line-height:1.2!important;text-decoration:none!important;cursor:pointer;text-shadow:none!important;white-space:nowrap!important;box-sizing:border-box!important;}',
          '.dshStar_go{background:#f6c453!important;color:#18140b!important;border:1px solid #ffe08a!important;box-shadow:0 3px 10px rgba(0,0,0,.35)!important;}',
          '.dshStar_ok{flex:1 1 auto!important;background:#ffffff!important;color:#141a2e!important;border:2px solid #9fd4ff!important;box-shadow:0 4px 14px rgba(0,0,0,.45)!important;}',
        ].join('\n')
        document.head.appendChild(s)
      }
      // 2026-12-20 补单：整张卡片用仓鼠大脸底图铺满（按原图 1440×1066 比例、不裁掉整只仓鼠），
      // 只在文字下方垫一层淡暗渐变 + 描边阴影，不再用 #17181d 实底挡住下半截。
      // 单独一张 style（带插件 id），避免三个插件共用基础样式时后加载的把底图冲掉。
      const bgId = 'dsh-star-prompt-bg-' + STAR_ID
      if (document.getElementById(bgId)) return
      let bgUrl = API + '/star-bg'
      try { bgUrl = new URL(API + '/star-bg', document.baseURI).href } catch {}
      const scope = '.dshStar_card[data-star-id="' + STAR_ID + '"]'
      const bg = document.createElement('style')
      bg.id = bgId
      bg.dataset.plugin = 'dsh-star-prompt'
      bg.textContent = [
        scope + '{width:400px!important;max-width:calc(100vw - 28px)!important;aspect-ratio:1440 / 1066!important;max-height:calc(100vh - 116px)!important;padding:16px!important;display:flex!important;flex-direction:column!important;justify-content:flex-end!important;background:transparent!important;background-color:transparent!important;background-image:linear-gradient(180deg,rgba(8,9,15,0) 0%,rgba(8,9,15,0) 47%,rgba(8,9,15,.18) 60%,rgba(8,9,15,.42) 74%,rgba(8,9,15,.62) 87%,rgba(8,9,15,.72) 100%),url("' + bgUrl + '")!important;background-size:100% 100%,cover!important;background-position:center,center center!important;background-repeat:no-repeat!important;border:1px solid rgba(255,255,255,.5)!important;border-radius:16px!important;box-shadow:0 14px 38px rgba(0,0,0,.42)!important;overflow:hidden!important;}',
        scope + ' .dshStar_title{color:#ffffff!important;font-size:15px!important;font-weight:800!important;line-height:1.45!important;letter-spacing:.1px;text-shadow:0 1px 2px rgba(0,0,0,.95),0 0 5px rgba(0,0,0,.9),0 0 12px rgba(0,0,0,.7)!important;-webkit-text-stroke:.25px rgba(0,0,0,.35);paint-order:stroke fill;}',
        scope + ' .dshStar_x{width:25px!important;height:25px!important;margin:-2px -3px 0 0!important;border:1px solid rgba(255,255,255,.65)!important;border-radius:8px!important;background:rgba(12,14,22,.7)!important;color:#ffffff!important;font-size:16px!important;line-height:21px!important;text-shadow:0 1px 2px rgba(0,0,0,.8)!important;box-shadow:0 2px 8px rgba(0,0,0,.35)!important;}',
        scope + ' .dshStar_text{color:#fbfcff!important;font-size:13px!important;font-weight:600!important;line-height:1.5!important;margin:0 0 6px!important;text-shadow:0 1px 2px rgba(0,0,0,.95),0 0 6px rgba(0,0,0,.85)!important;}',
        scope + ' .dshStar_repo{align-self:flex-start!important;margin:0 0 9px!important;padding:1px 7px!important;border-radius:6px!important;background:rgba(8,10,16,.45)!important;color:#f4f8ff!important;font-size:12px!important;font-weight:600!important;text-decoration:none!important;text-shadow:0 1px 2px rgba(0,0,0,.9)!important;}',
        scope + ' .dshStar_go{background:#f6c453!important;color:#18140b!important;border:1px solid #ffe08a!important;font-weight:700!important;box-shadow:0 3px 10px rgba(0,0,0,.35)!important;}',
        scope + ' .dshStar_ok{flex:1 1 auto!important;background:#ffffff!important;color:#141a2e!important;border:2px solid #9fd4ff!important;font-weight:800!important;box-shadow:0 4px 14px rgba(0,0,0,.45)!important;}',
      ].join('\n')
      document.head.appendChild(bg)
    }

    function starQueueNext() {
      const q = window.__dshStarCards
      if (!q) return
      const next = q.list.shift()
      if (next) { q.active = true; setTimeout(next, 60) } else { q.active = false }
    }
    function showStarCard() {
      if (typeof document === 'undefined') return
      const run = () => {
        if (starAlreadyDone()) { starQueueNext(); return }
        installStarCss()
        try {
          const old = document.querySelector('.dshStar_card[data-star-id="' + STAR_ID + '"]')
          if (old) old.remove()
        } catch {}
        const card = document.createElement('div')
        card.className = 'dshStar_card'
        card.dataset.starId = STAR_ID
        card.setAttribute('role', 'dialog')
        card.setAttribute('aria-label', '给 ' + STAR_ID + ' 点个 Star')
        const top = document.createElement('div'); top.className = 'dshStar_top'
        const title = document.createElement('div'); title.className = 'dshStar_title'; title.textContent = '觉得好用的话，去 GitHub 点个 Star 吧 ⭐'
        const x = document.createElement('button'); x.type = 'button'; x.className = 'dshStar_x'; x.setAttribute('aria-label', '知道了，不再提醒'); x.title = '知道了，不再提醒'; x.textContent = '×'
        top.appendChild(title); top.appendChild(x)
        const text = document.createElement('div'); text.className = 'dshStar_text'; text.textContent = '用着顺手的话，给个小 Star 就算支持啦～'
        const repo = document.createElement('a'); repo.className = 'dshStar_repo'; repo.href = STAR_REPO; repo.target = '_blank'; repo.rel = 'noopener noreferrer'; repo.textContent = STAR_REPO.replace('https://', '')
        const actions = document.createElement('div'); actions.className = 'dshStar_actions'
        const go = document.createElement('a'); go.className = 'dshStar_go'; go.href = STAR_REPO; go.target = '_blank'; go.rel = 'noopener noreferrer'; go.textContent = '去 Star'
        const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'dshStar_ok'; ok.textContent = '知道了，不再提醒'
        actions.appendChild(go); actions.appendChild(ok)
        card.appendChild(top); card.appendChild(text); card.appendChild(repo); card.appendChild(actions)
        document.body.appendChild(card)
        let closed = false
        const close = (choice, delay) => {
          if (closed) return
          closed = true
          starMarkDone(choice)
          try { if (typeof 停Star轮询 === 'function') 停Star轮询() } catch {}
          const remove = () => {
            try { card.remove() } catch {}
            starQueueNext()
          }
          if (delay) setTimeout(remove, delay); else remove()
        }
        x.addEventListener('click', () => close('dismiss', 0))
        ok.addEventListener('click', () => close('dismiss', 0))
        go.addEventListener('click', () => close('star', 120))
      }
      const q = window.__dshStarCards || (window.__dshStarCards = { active: false, list: [] })
      if (q.active) { q.list.push(run); return }
      q.active = true
      run()
    }
    function maybeStarCard(force) {
      try {
        if (starShownThisSession || starAlreadyDone()) return
        if (!force && Date.now() - STAR_START_AT < STAR_GRACE_MS) return
        starShownThisSession = true
        starMarkShown()
        showStarCard()
      } catch {}
    }

    function apply(ctx) {
      installBaseCss()
      paint()
      // 从宿主拉权威配置（失败就先按缓存画着）
      api('/state').then((p) => {
        if (p && p.state) setState(p.state, { save: false })
      }).catch(() => {})
      // 供「外观设置独立小窗」实时套用改动（没装小窗插件时不会有事件，完全不影响原功能）
      try {
        if (typeof window !== 'undefined' && !window.__dshBgAppBridge) {
          window.__dshBgAppBridge = (ev) => {
            const d = ev && ev.detail
            if (d && d.plugin === 'bg' && d.state && typeof d.state === 'object') {
              const changed = JSON.stringify(normalize(d.state)) !== JSON.stringify(state)
              try { setState(d.state, changed ? undefined : { save: false }) } catch {}
            }
          }
          window.addEventListener('dsh-appearance:apply', window.__dshBgAppBridge)
        }
      } catch {}
      try {
        ctx.slots.inject('settings.general.item', () => ctx.slots.register({
          name: 'settings.general.item',
          id: 'dsh-bg',
          order: 13,
          registrant: PLUGIN_ID,
        }, BgRow))
      } catch (e) {
        try { console.warn('[dsh-bg] 注册设置行失败：', e) } catch {}
      }
    }

    const inject = ['slots']

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})