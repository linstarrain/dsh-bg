// dsh-bg · 导出到 Wallpaper Engine（2026-12-24）
//
// 把 dsh-bg 现在的背景（渐变 / 图片 / 视频）做成一个独立的网页壁纸工程，直接写进
// Wallpaper Engine 的 projects\myprojects\dsh-bg\：
//   project.json   —— WE 工程描述（type: web / file: index.html / preview）
//   index.html     —— 独立网页壁纸（只用 HTML/CSS/JS，不依赖 DSH，也不读 DSH 的任何东西）
//   preview.jpg|png—— 预览图
//   media\…        —— 当前素材（图片原样拷；视频转成 WebM/VP9，WE 的网页内核才放得出）
//
// 导出一次就是「更新同一个工程」：文件夹固定 dsh-bg，反复导出只会覆盖它。
//
// 找 WE 目录的顺序：env DSH_BG_WE_DIR → Steam 注册表 SteamPath + libraryfolders.vdf
//   → 常见路径（C:\Program Files (x86)\Steam、各盘 SteamLibrary）。
// 预览图用 ffmpeg 抽帧 / 缩图；渐变用 Edge 无头截图。找不到工具就退化成「没有 preview」或原图当 preview。

import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const 工程文件夹 = 'dsh-bg'
export const 预览宽 = 640
export const 预览高 = 360

const 色板 = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
const 名字 = /^(img|vid)-[a-f0-9]{10}\.[a-z0-9]{2,5}$/i
const 模式名 = { gradient: '渐变', image: '图片', video: '视频' }

function 夹(v, lo, hi, dft) {
  const n = Number(v)
  if (!Number.isFinite(n)) return dft
  return Math.max(lo, Math.min(hi, n))
}

function 规整色(colors) {
  const 原 = Array.isArray(colors) ? colors.filter((c) => typeof c === 'string' && 色板.test(c)).slice(0, 8) : []
  return 原.length >= 2 ? 原 : ['#1b1f4b', '#5b3fa8', '#5eead4']
}

export function 规整(raw) {
  const s = raw && typeof raw === 'object' ? raw : {}
  const g = s.gradient && typeof s.gradient === 'object' ? s.gradient : {}
  const 图 = typeof s.image === 'string' && 名字.test(s.image) && s.image.startsWith('img-') ? s.image : ''
  const 视 = typeof s.video === 'string' && 名字.test(s.video) && s.video.startsWith('vid-') ? s.video : ''
  return {
    mode: s.mode === 'gradient' || s.mode === 'image' || s.mode === 'video' ? s.mode : 'off',
    gradient: {
      preset: typeof g.preset === 'string' && /^[a-z0-9_-]{1,24}$/i.test(g.preset) ? g.preset : 'custom',
      colors: 规整色(g.colors),
      angle: Math.round(夹(g.angle, 0, 360, 135)),
      flow: g.flow !== false,
      flowSpeed: Math.round(夹(g.flowSpeed, 20, 500, 100)),
    },
    image: 图,
    video: 视,
    opacity: Math.round(夹(s.opacity, 10, 100, 55)),
    scrim: Math.round(夹(s.scrim, 0, 85, 30)),
    ui: Math.round(夹(s.ui, 0, 100, 26)),
    posX: Math.round(夹(s.posX, -100, 100, 0)),
    posY: Math.round(夹(s.posY, -100, 100, 0)),
    zoom: Math.round(夹(s.zoom, 20, 300, 100)),
  }
}

function hexA(hex, alpha) {
  let c = String(hex || '').replace('#', '')
  if (c.length === 3 || c.length === 4) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2]
  if (c.length < 6) return 'rgba(255,255,255,' + alpha + ')'
  const n = parseInt(c.slice(0, 6), 16)
  if (!Number.isFinite(n)) return 'rgba(255,255,255,' + alpha + ')'
  return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha + ')'
}

/* 和 dsh-bg 浏览器半边同一套画法：渐变层 + 泛光层 + 暗幕；图片 / 视频按 posX / posY / zoom 摆。 */
export function 造壁纸页面(状态, 素材名) {
  const st = 规整(状态)
  let 模式 = st.mode
  if (模式 === 'image' && !st.image) 模式 = 'gradient'
  if (模式 === 'video' && !st.video) 模式 = 'gradient'

  const g = st.gradient
  const 色 = g.colors
  const 渐 = 'linear-gradient(' + g.angle + 'deg, ' + 色.join(', ') + ')'
  const 辉 = 'radial-gradient(38% 42% at 18% 22%, ' + hexA(色[0], 0.55) + ', transparent 70%), radial-gradient(42% 46% at 82% 78%, ' + hexA(色[色.length - 1], 0.45) + ', transparent 72%)'
  const 流速 = Math.max(20, Math.min(500, Number(g.flowSpeed) || 100)) / 100
  const 渐变时长 = (46 / 流速).toFixed(2) + 's'
  const 辉时长 = (26 / 流速).toFixed(2) + 's'
  const 流类 = g.flow ? ' dshbg-flow' : ''
  const 摆 = 'left:' + (50 + st.posX) + '%;top:' + (50 + st.posY) + '%;width:' + st.zoom + '%;height:' + st.zoom + '%;right:auto;bottom:auto;transform:translate(-50%,-50%)'

  const 标题 = 'DSH-BG · ' + 模式名[模式]
  let 主体 = ''
  if (模式 === 'gradient') {
    主体 =
      '  <div class="dshbg-fill dshbg-grad' + 流类 + '" style="background-image:' + 渐 + ';animation-duration:' + 渐变时长 + '"></div>\n' +
      '  <div class="dshbg-glow" style="background-image:' + 辉 + ';animation-duration:' + 辉时长 + '"></div>\n'
  } else if (模式 === 'image') {
    主体 = '  <img class="dshbg-fill dshbg-img" src="media/' + 素材名 + '" alt="" draggable="false" style="' + 摆 + '">\n'
  } else {
    主体 = '  <video class="dshbg-fill dshbg-vid" src="media/' + 素材名 + '" style="' + 摆 + '" muted autoplay loop playsinline preload="auto"></video>\n'
  }

  const 暗幕 = 'rgba(5,7,14,' + (st.scrim / 100).toFixed(2) + ')'

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>${标题}</title>
<!-- 由 dsh-bg 导出 · Wallpaper Engine 本地网页壁纸 · 独立页面，不依赖 DSH -->
<style>
html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#0a0a14}
#dsh-bg-layer{position:fixed;inset:0;overflow:hidden;background:#0a0a14;opacity:${(st.opacity / 100).toFixed(2)};pointer-events:none}
#dsh-bg-layer .dshbg-fill{position:absolute;inset:0;width:100%;height:100%}
#dsh-bg-layer .dshbg-grad{background-size:280% 280%;background-position:50% 50%}
#dsh-bg-layer .dshbg-grad.dshbg-flow{animation:dshbgDrift 46s ease-in-out infinite}
@keyframes dshbgDrift{0%{background-position:0% 35%}25%{background-position:60% 0%}50%{background-position:100% 65%}75%{background-position:40% 100%}100%{background-position:0% 35%}}
#dsh-bg-layer .dshbg-glow{position:absolute;inset:-10%;mix-blend-mode:screen;opacity:.7;filter:blur(34px);animation:dshbgBreath 26s ease-in-out infinite alternate}
@keyframes dshbgBreath{0%{transform:translate3d(-2%,-1%,0) scale(1)}100%{transform:translate3d(2%,2%,0) scale(1.08)}}
#dsh-bg-layer .dshbg-img{object-fit:cover;image-rendering:auto;image-rendering:high-quality}
#dsh-bg-layer .dshbg-vid{object-fit:cover;background:#000}
#dsh-bg-layer .dshbg-scrim{position:absolute;inset:0;background:${暗幕}}
</style>
</head>
<body>
<div id="dsh-bg-layer" aria-hidden="true">
${主体}  <div class="dshbg-scrim"></div>
</div>
<script>
(function () {
  var v = document.querySelector('#dsh-bg-layer video');
  if (!v) return;
  function play() { try { var p = v.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} }
  v.addEventListener('canplay', play);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { try { v.pause(); } catch (e) {} } else { play(); }
  });
  play();
})();
</script>
</body>
</html>
`
}

/* ── 找 Wallpaper Engine 的 myprojects 目录 ─────────────────────────── */

function 去重(arr) {
  const seen = new Set()
  const out = []
  for (const x of arr) {
    if (!x) continue
    const k = String(x).toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push(String(x))
  }
  return out
}

function Steam库们(env = process.env) {
  const 家 = []
  if (env.SteamPath) 家.push(env.SteamPath)
  if (env.STEAM_PATH) 家.push(env.STEAM_PATH)
  if (process.platform === 'win32') {
    try {
      const r = execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { encoding: 'utf8', timeout: 4000, windowsHide: true })
      const m = /SteamPath\s+REG_SZ\s+(.+)/.exec(r)
      if (m && m[1]) 家.push(m[1].trim())
    } catch {}
  }
  if (process.platform === 'darwin') 家.push(join(homedir(), 'Library/Application Support/Steam'))
  if (process.platform === 'linux') 家.push(join(homedir(), '.steam/steam'), join(homedir(), '.local/share/Steam'))
  家.push('C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam')

  const 库 = []
  for (const h of 去重(家)) {
    if (!h) continue
    const 根 = h.replace(/[\\/]+$/, '')
    库.push(根)
    try {
      const vdf = join(根, 'steamapps', 'libraryfolders.vdf')
      if (existsSync(vdf)) {
        const 文 = readFileSync(vdf, 'utf8')
        const re = /"path"\s+"([^"]+)"/g
        let m
        while ((m = re.exec(文)) !== null) {
          if (m[1]) 库.push(m[1].replace(/\\\\/g, '\\'))
        }
      }
    } catch {}
  }
  if (process.platform === 'win32') {
    for (const d of 'CDEFGHIJKLMNOPQRSTUVWXYZAB') {
      const p = d + ':\\SteamLibrary'
      if (existsSync(p)) 库.push(p)
    }
  }
  return 去重(库)
}

export function 找WE目录(env = process.env) {
  if (env.DSH_BG_WE_DIR && existsSync(env.DSH_BG_WE_DIR)) return env.DSH_BG_WE_DIR
  for (const lib of Steam库们(env)) {
    const 工地 = join(lib, 'steamapps', 'common', 'wallpaper_engine')
    if (!existsSync(工地)) continue
    const 项目 = join(工地, 'projects', 'myprojects')
    try { mkdirSync(项目, { recursive: true }) } catch {}
    if (existsSync(项目)) return 项目
  }
  return ''
}

/* ── 找 ffmpeg / ffprobe / msedge ──────────────────────────────────── */

function 在PATH(名) {
  try {
    const r = spawnSync(名, ['-version'], { encoding: 'utf8', timeout: 5000, windowsHide: true })
    return r && r.status === 0 ? 名 : ''
  } catch { return '' }
}

export function 找ffmpeg(env = process.env) {
  const 候选 = []
  if (env.DSH_BG_FFMPEG) 候选.push(env.DSH_BG_FFMPEG)
  候选.push('C:\\ffmpeg\\bin\\ffmpeg.exe')
  for (const p of 候选) { try { if (existsSync(p)) return p } catch {} }
  return 在PATH('ffmpeg')
}

export function 找ffprobe(ffmpeg位, env = process.env) {
  if (env.DSH_BG_FFPROBE && existsSync(env.DSH_BG_FFPROBE)) return env.DSH_BG_FFPROBE
  if (ffmpeg位) {
    const 旁 = join(dirname(ffmpeg位), 'ffprobe' + (process.platform === 'win32' ? '.exe' : ''))
    if (existsSync(旁)) return 旁
  }
  return 在PATH('ffprobe')
}

export function 找edge(env = process.env) {
  const 候选 = []
  if (env.DSH_BG_EDGE) 候选.push(env.DSH_BG_EDGE)
  候选.push(
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  )
  for (const p of 候选) { try { if (existsSync(p)) return p } catch {} }
  return ''
}

/* ── 预览图 ────────────────────────────────────────────────────────── */

function 跑(cmd, 参数, 超时 = 45000) {
  try {
    const r = spawnSync(cmd, 参数, { timeout: 超时, windowsHide: true, encoding: 'utf8' })
    return !!(r && r.status === 0)
  } catch { return false }
}

function 缩图参数() {
  return 'scale=' + 预览宽 + ':' + 预览高 + ':force_original_aspect_ratio=increase,crop=' + 预览宽 + ':' + 预览高
}

function 视频编码(ffprobe位, 文件) {
  if (!ffprobe位) return ''
  try {
    const r = spawnSync(ffprobe位, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name', '-of', 'default=nw=1:nk=1', 文件], { encoding: 'utf8', timeout: 15000, windowsHide: true })
    return String((r && r.stdout) || '').trim().split(/\r?\n/)[0] || ''
  } catch { return '' }
}

function 视频宽(ffprobe位, 文件) {
  if (!ffprobe位) return 0
  try {
    const r = spawnSync(ffprobe位, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width', '-of', 'default=nw=1:nk=1', 文件], { encoding: 'utf8', timeout: 15000, windowsHide: true })
    return Number(String((r && r.stdout) || '').trim()) || 0
  } catch { return 0 }
}

/* Wallpaper Engine 的网页内核（CEF）不认 H.264；视频素材统一转成 WebM（VP9、无音轨）。
   webm 且本来就是 vp8 / vp9 / av1 的原样拷。返回 { 名: 媒体文件名, 注意: '' | 提示 }。 */
function 备视频(素材源, 媒体目录, 原名) {
  const ff = 找ffmpeg()
  const fp = 找ffprobe(ff)
  const ext = extname(原名).toLowerCase()
  const 编码 = 视频编码(fp, 素材源)
  const 直通 = ext === '.webm' && ['vp8', 'vp9', 'av1'].includes(编码)

  if (直通) {
    copyFileSync(素材源, join(媒体目录, 原名))
    return { 名: 原名, 注意: '' }
  }
  const 出 = 原名.replace(/\.[^.]+$/, '') + '.webm'
  const 出路径 = join(媒体目录, 出)
  if (!ff) {
    copyFileSync(素材源, join(媒体目录, 原名))
    return { 名: 原名, 注意: '没找到 ffmpeg，视频原样拷了；Wallpaper Engine 的网页内核不认 H.264，可能黑屏' }
  }
  const 宽 = 视频宽(fp, 素材源)
  const 参 = ['-y', '-loglevel', 'error', '-i', 素材源, '-an', '-c:v', 'libvpx-vp9', '-crf', '33', '-b:v', '0', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4', '-pix_fmt', 'yuv420p']
  if (宽 > 2560) 参.push('-vf', 'scale=2560:-2')
  参.push(出路径)
  const 成 = 跑(ff, 参, 900000) && existsSync(出路径) && statSync(出路径).size > 0
  if (成) return { 名: 出, 注意: '' }
  try { if (existsSync(出路径)) rmSync(出路径, { force: true }) } catch {}
  copyFileSync(素材源, join(媒体目录, 原名))
  return { 名: 原名, 注意: '视频转 WebM 没成功，原样拷了；Wallpaper Engine 的网页内核可能不认这个编码' }
}

function 视频时长(ffprobe位, 文件) {
  if (!ffprobe位) return 0
  try {
    const r = spawnSync(ffprobe位, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', 文件], { encoding: 'utf8', timeout: 15000, windowsHide: true })
    return Number(String((r && r.stdout) || '').trim()) || 0
  } catch { return 0 }
}

/* 返回 preview 文件名（'' 表示没做出来）。 */
function 做预览({ 模式, 素材源, index文件, 工程目录 }) {
  const ff = 找ffmpeg()
  const 出 = join(工程目录, 'preview.jpg')

  if (模式 === 'image' && 素材源) {
    if (ff && 跑(ff, ['-y', '-loglevel', 'error', '-i', 素材源, '-vf', 缩图参数(), '-frames:v', '1', '-q:v', '3', 出]) && existsSync(出)) return 'preview.jpg'
    // 没 ffmpeg：原图直接当预览（WE 认 jpg / png / gif）
    const ext = extname(素材源).toLowerCase()
    if (ext === '.jpg' || ext === '.jpeg' || ext === '.png' || ext === '.gif') {
      try {
        copyFileSync(素材源, join(工程目录, 'preview' + (ext === '.jpeg' ? '.jpg' : ext)))
        return 'preview' + (ext === '.jpeg' ? '.jpg' : ext)
      } catch {}
    }
    return ''
  }

  if (模式 === 'video' && 素材源) {
    if (!ff) return ''
    const 时长 = 视频时长(找ffprobe(ff), 素材源)
    const 秒们 = []
    if (时长 > 0) 秒们.push(Math.min(2, Math.max(0.2, 时长 * 0.25)).toFixed(2))
    秒们.push('1', '0')
    for (const ss of 秒们) {
      尝试: {
        const 参 = ['-y', '-loglevel', 'error', '-ss', ss, '-i', 素材源, '-frames:v', '1', '-vf', 缩图参数(), '-q:v', '3', 出]
        if (跑(ff, 参) && existsSync(出) && statSync(出).size > 0) return 'preview.jpg'
      }
    }
    return ''
  }

  if (模式 === 'gradient') {
    const edge = 找edge()
    if (!edge) return ''
    let 临时 = ''
    try { 临时 = mkdtempSync(join(tmpdir(), 'dshbg-we-')) } catch { 临时 = '' }
    const png = join(工程目录, 'preview.png')
    const url = pathToFileURL(index文件).href
    const 基本 = ['--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--force-device-scale-factor=1', '--window-size=' + 预览宽 + ',' + 预览高]
    if (临时) 基本.push('--user-data-dir=' + 临时)
    let ok = 跑(edge, ['--headless=new', ...基本, '--screenshot=' + png, url], 40000)
    if (!(ok && existsSync(png))) ok = 跑(edge, ['--headless', ...基本, '--screenshot=' + png, url], 40000)
    if (临时) { try { rmSync(临时, { recursive: true, force: true }) } catch {} }
    if (existsSync(png) && statSync(png).size > 0) return 'preview.png'
    try { if (existsSync(png)) rmSync(png, { force: true }) } catch {}
    return ''
  }
  return ''
}

/* ── 导出 ──────────────────────────────────────────────────────────── */

export function 导出壁纸({ 根, 状态, we目录, 环境 } = {}) {
  if (!根) throw new Error('没给背景素材目录（根）')
  const st = 规整(状态)
  if (st.mode === 'off') throw new Error('背景现在是「关」，先在 dsh-bg 里选一个背景（渐变 / 图片 / 视频）再导出')

  let 模式 = st.mode
  let 素材 = ''
  if (模式 === 'image') 素材 = st.image
  if (模式 === 'video') 素材 = st.video
  if ((模式 === 'image' || 模式 === 'video') && !素材) 模式 = 'gradient'

  let 素材源 = ''
  if (模式 === 'image' || 模式 === 'video') {
    素材源 = join(根, 素材)
    if (!existsSync(素材源)) throw new Error('找不到当前的' + (模式 === 'image' ? '图片' : '视频') + '素材：' + 素材源)
  }

  const 项目根 = we目录 || 找WE目录(环境)
  if (!项目根) throw new Error('没找到 Wallpaper Engine 的 projects\\myprojects 目录；可以设环境变量 DSH_BG_WE_DIR 指过去')
  try { mkdirSync(项目根, { recursive: true }) } catch {}
  if (!existsSync(项目根)) throw new Error('Wallpaper Engine 的 myprojects 目录不存在：' + 项目根)

  const 工程目录 = join(项目根, 工程文件夹)
  mkdirSync(工程目录, { recursive: true })

  // 清掉上一次留下的（换模式时旧的 media / preview 不残留）
  try { rmSync(join(工程目录, 'media'), { recursive: true, force: true }) } catch {}
  try { rmSync(join(工程目录, 'preview.jpg'), { force: true }) } catch {}
  try { rmSync(join(工程目录, 'preview.png'), { force: true }) } catch {}

  let 媒体相对 = ''
  let 视频注意 = ''
  let 媒体名 = 素材
  if (素材) {
    const 媒体目录 = join(工程目录, 'media')
    mkdirSync(媒体目录, { recursive: true })
    if (模式 === 'video') {
      const 转 = 备视频(素材源, 媒体目录, 素材)
      媒体名 = 转.名
      视频注意 = 转.注意
    } else {
      copyFileSync(素材源, join(媒体目录, 素材))
    }
    媒体相对 = 'media/' + 媒体名
  }

  const index文件 = join(工程目录, 'index.html')
  writeFileSync(index文件, 造壁纸页面(st, 媒体名), 'utf8')

  let 预览 = ''
  try { 预览 = 做预览({ 模式, 素材源, index文件, 工程目录 }) } catch { 预览 = '' }

  const 标题 = 'DSH-BG · ' + 模式名[模式]
  const 说明 = '由 dsh-bg 导出的本地网页壁纸：' + 模式名[模式] + (素材 ? '（' + 素材 + '）' : '（' + st.gradient.angle + '° · ' + st.gradient.colors.join(' ') + '）') + '。独立页面，不依赖 DSH。'
  const 工程 = {
    title: 标题,
    description: 说明,
    type: 'web',
    file: 'index.html',
    contentrating: 'Everyone',
    general: { supportsaudioprocessing: false },
  }
  if (预览) 工程.preview = 预览
  writeFileSync(join(工程目录, 'project.json'), JSON.stringify(工程, null, 2) + '\n', 'utf8')

  let 字节 = 0
  try {
    const 列 = (d) => readdirSync(d, { withFileTypes: true })
    for (const e of 列(工程目录)) {
      if (e.isFile()) 字节 += statSync(join(工程目录, e.name)).size
      else if (e.isDirectory()) for (const f of 列(join(工程目录, e.name))) if (f.isFile()) 字节 += statSync(join(工程目录, e.name, f.name)).size
    }
  } catch {}

  return {
    ok: true,
    dir: 工程目录,
    title: 标题,
    mode: 模式,
    素材: 媒体相对,
    preview: 预览,
    bytes: 字节,
    note: 模式 !== st.mode ? '还没选' + 模式名[st.mode] + '素材，按渐变导出了' : (视频注意 || ''),
  }
}

/* ── 双击 / 命令行入口 ─────────────────────────────────────────────── */

const 默认家 = process.env.DSH_HOME || join(homedir(), '.dsh')
const 默认根 = process.env.DSH_BG_DIR || join(默认家, 'background')

async function 主() {
  const 参数 = process.argv.slice(2)
  let 输出JSON = false
  for (const a of 参数) if (a === '--json') 输出JSON = true
  try {
    const 配置 = join(默认根, '背景配置.json')
    const 状态 = existsSync(配置) ? JSON.parse(readFileSync(配置, 'utf8')) : {}
    const r = 导出壁纸({ 根: 默认根, 状态 })
    if (输出JSON) { console.log(JSON.stringify(r)); return }
    console.log('已导出到 Wallpaper Engine：' + r.title)
    console.log('工程目录：' + r.dir)
    console.log('素材：' + (r.素材 || '（渐变，无素材）') + '　预览：' + (r.preview || '（无）') + '　共 ' + Math.round(r.bytes / 1024) + ' KB')
    if (r.note) console.log('注意：' + r.note)
    console.log('打开 Wallpaper Engine → 本地壁纸 → 找「' + r.title + '」→ 应用即可。')
  } catch (e) {
    const 错 = String((e && e.message) || e)
    if (输出JSON) console.log(JSON.stringify({ ok: false, error: 错 }))
    else console.error('没导成：' + 错)
    process.exitCode = 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  主()
}