// DSH 背景插件 · 宿主半边（2026-12-19 建）
//
// 给浏览器那半边的「背景（渐变 / 图片 / 视频）」面板用：
//   GET  /dsh-bg/state                 读当前配置 + 已上传的图片/视频清单
//   POST /dsh-bg/state                 存配置（背景配置.json）
//   POST /dsh-bg/upload?kind=image|video   传一张图 / 一个视频（原样字节，x-filename 是 encodeURIComponent 过的名字）
//   GET  /dsh-bg/media?name=…          取已上传的图 / 视频（视频支持 Range，好拖动/循环）
//   POST /dsh-bg/we-export             把现在的背景导出成 Wallpaper Engine 本地网页壁纸（myprojects\dsh-bg）
//
// 数据全放背景数据目录（默认 $DSH_HOME/background，可用 DSH_BG_DIR 覆盖）：
// 背景配置.json + img-<hash>.<ext> / vid-<hash>.<ext>。
// 不碰 custom.css，不碰 dsh-custom-css；浏览器那半边只在「背景开着」时叠自己的样式。

import { createHash } from 'node:crypto'
import { appendFileSync, closeSync, createReadStream, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
import { 导出壁纸 } from './we-export.mjs'

export const name = 'dsh-bg'

const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh')
const 根 = process.env.DSH_BG_DIR || join(DSH_HOME, 'background')
const 配置文件 = join(根, '背景配置.json')
const 插件日志 = join(根, 'debug.log')
const 星图文件 = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'star-bg.jpg')
const 单件上限 = 300 * 1024 * 1024

const 图类 = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif',
}
const 视频类 = {
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.ogv': 'video/ogg',
}
const 默认渐变 = { preset: 'aurora', colors: ['#071e2c', '#0b3b4a', '#0f766e', '#4f6ee8', '#7c3aed', '#db2777'], angle: 135, flow: true, flowSpeed: 100 }

function 记(msg) {
  try {
    mkdirSync(根, { recursive: true })
    appendFileSync(插件日志, `[${new Date().toISOString()}] ${msg}\n`, 'utf8')
  } catch {}
}

function 夹(v, lo, hi, dft) {
  const n = Number(v)
  if (!Number.isFinite(n)) return dft
  return Math.max(lo, Math.min(hi, n))
}

const 色板 = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
const 名字 = /^(img|vid)-[a-f0-9]{10}\.[a-z0-9]{2,5}$/i

function 规整状态(raw) {
  const s = raw && typeof raw === 'object' ? raw : {}
  const g = s.gradient && typeof s.gradient === 'object' ? s.gradient : {}
  const 原色 = Array.isArray(g.colors) ? g.colors.filter((c) => typeof c === 'string' && 色板.test(c)).slice(0, 8) : []
  const 色们 = 原色.length >= 2 ? 原色 : 默认渐变.colors
  const 图 = typeof s.image === 'string' && 名字.test(s.image) && s.image.startsWith('img-') ? s.image : ''
  const 视 = typeof s.video === 'string' && 名字.test(s.video) && s.video.startsWith('vid-') ? s.video : ''
  return {
    mode: s.mode === 'gradient' || s.mode === 'image' || s.mode === 'video' ? s.mode : 'off',
    gradient: {
      preset: typeof g.preset === 'string' && /^[a-z0-9_-]{1,24}$/i.test(g.preset) ? g.preset : 默认渐变.preset,
      colors: 色们,
      angle: Math.round(夹(g.angle, 0, 360, 默认渐变.angle)),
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

function 读配置() {
  try {
    if (existsSync(配置文件)) return 规整状态(JSON.parse(readFileSync(配置文件, 'utf8')))
  } catch (e) {
    记(`读配置失败（用默认）：${String((e && e.message) || e)}`)
  }
  return 规整状态({})
}

function 写配置(state) {
  mkdirSync(根, { recursive: true })
  const tmp = 配置文件 + '.tmp'
  writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8')
  renameSync(tmp, 配置文件)
}

// 从文件头读图片原始像素尺寸（不缩放、不解码整图，纯读取前 256KB）
function 读图尺寸(文件) {
  let fd
  try {
    const 大小 = statSync(文件).size
    fd = openSync(文件, 'r')
    const 头 = Buffer.alloc(Math.min(大小, 256 * 1024))
    readSync(fd, 头, 0, 头.length, 0)
    const ext = extname(文件).toLowerCase()
    let w = 0
    let h = 0
    if (ext === '.gif' && 头.length >= 10 && 头.slice(0, 3).toString('latin1') === 'GIF') {
      w = 头.readUInt16LE(6)
      h = 头.readUInt16LE(8)
    } else if (ext === '.png' && 头.length >= 24 && 头[0] === 0x89 && 头[1] === 0x50 && 头[2] === 0x4e && 头[3] === 0x47) {
      w = 头.readUInt32BE(16)
      h = 头.readUInt32BE(20)
    } else if (ext === '.bmp' && 头.length >= 26 && 头[0] === 0x42 && 头[1] === 0x4d) {
      w = Math.abs(头.readInt32LE(18))
      h = Math.abs(头.readInt32LE(22))
    } else if (ext === '.webp' && 头.length >= 30 && 头.slice(0, 4).toString('latin1') === 'RIFF' && 头.slice(8, 12).toString('latin1') === 'WEBP') {
      const 块 = 头.slice(12, 16).toString('latin1')
      if (块 === 'VP8X') {
        w = 1 + 头.readUIntLE(24, 3)
        h = 1 + 头.readUIntLE(27, 3)
      } else if (块 === 'VP8 ' && 头[23] === 0x9d && 头[24] === 0x01 && 头[25] === 0x2a) {
        w = 头.readUInt16LE(26) & 0x3fff
        h = 头.readUInt16LE(28) & 0x3fff
      } else if (块 === 'VP8L' && 头[20] === 0x2f && 头.length >= 25) {
        const bits = 头.readUInt32LE(21)
        w = (bits & 0x3fff) + 1
        h = ((bits >> 14) & 0x3fff) + 1
      }
    } else if ((ext === '.jpg' || ext === '.jpeg') && 头.length >= 4 && 头[0] === 0xff && 头[1] === 0xd8) {
      let p = 2
      while (p + 9 < 头.length) {
        if (头[p] !== 0xff) { p += 1; continue }
        while (p < 头.length && 头[p] === 0xff) p += 1
        if (p >= 头.length) break
        const m = 头[p]
        p += 1
        if (m === 0x01 || (m >= 0xd0 && m <= 0xd9)) continue
        if (p + 2 > 头.length) break
        const len = 头.readUInt16BE(p)
        if (len < 2) break
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
          if (p + 7 <= 头.length) {
            h = 头.readUInt16BE(p + 3)
            w = 头.readUInt16BE(p + 5)
          }
          break
        }
        p += len
      }
    }
    if (w > 0 && h > 0 && w <= 100000 && h <= 100000) return { width: w, height: h }
  } catch {
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd) } catch {}
    }
  }
  return {}
}

function 列文件() {
  let 项 = []
  try {
    项 = readdirSync(根, { withFileTypes: true })
  } catch {
    return { images: [], videos: [] }
  }
  const images = []
  const videos = []
  for (const e of 项) {
    if (!e.isFile() || !名字.test(e.name)) continue
    let st
    try {
      st = statSync(join(根, e.name))
    } catch {
      continue
    }
    const 条 = { name: e.name, size: st.size, mtime: Math.round(st.mtimeMs) }
    if (e.name.startsWith('img-')) {
      const 尺寸 = 读图尺寸(join(根, e.name))
      if (尺寸.width) { 条.width = 尺寸.width; 条.height = 尺寸.height }
      images.push(条)
    } else {
      videos.push(条)
    }
  }
  images.sort((a, b) => b.mtime - a.mtime)
  videos.sort((a, b) => b.mtime - a.mtime)
  return { images, videos }
}

function 读请求体(req, 上限) {
  return new Promise((resolve, reject) => {
    const 块 = []
    let 总 = 0
    let 坏 = false
    req.on('data', (c) => {
      if (坏) return
      总 += c.length
      if (总 > 上限) {
        坏 = true
        reject(new Error('太大了（上限 ' + Math.round(上限 / 1024 / 1024) + 'MB）'))
        try { req.destroy() } catch {}
        return
      }
      块.push(c)
    })
    req.on('end', () => { if (!坏) resolve(Buffer.concat(块)) })
    req.on('error', (e) => { if (!坏) reject(e) })
  })
}

function 发JSON(res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8')
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'content-length': body.length, 'cache-control': 'no-store' })
  res.end(body)
}

async function 处理(req, res) {
  const url = new URL(req.url || '/', 'http://local')
  const p = url.pathname

  if (req.method === 'GET' && p === '/dsh-bg/state') {
    const state = 读配置()
    const { images, videos } = 列文件()
    发JSON(res, 200, { ok: true, state, images, videos })
    return
  }

  if (req.method === 'POST' && p === '/dsh-bg/state') {
    const body = await 读请求体(req, 1024 * 1024)
    let raw
    try {
      raw = JSON.parse(body.toString('utf8'))
    } catch {
      发JSON(res, 400, { ok: false, error: '不是合法 JSON' })
      return
    }
    const state = 规整状态(raw)
    写配置(state)
    发JSON(res, 200, { ok: true, state })
    return
  }

  if (req.method === 'POST' && p === '/dsh-bg/upload') {
    const kind = url.searchParams.get('kind') === 'video' ? 'video' : 'image'
    let 原名 = ''
    try {
      原名 = decodeURIComponent(String(req.headers['x-filename'] || ''))
    } catch {
      原名 = ''
    }
    const ext = extname(原名).toLowerCase()
    const 表 = kind === 'video' ? 视频类 : 图类
    if (表[ext] === undefined) {
      发JSON(res, 400, { ok: false, error: kind === 'video' ? '只收 mp4 / webm / mov / m4v / ogv' : '只收 png / jpg / webp / gif / avif' })
      return
    }
    let 字节
    try {
      字节 = await 读请求体(req, 单件上限)
    } catch (e) {
      发JSON(res, 413, { ok: false, error: String((e && e.message) || e) })
      return
    }
    if (!字节 || 字节.length === 0) {
      发JSON(res, 400, { ok: false, error: '空文件' })
      return
    }
    const h = createHash('sha1').update(字节).digest('hex').slice(0, 10)
    const 存名 = (kind === 'video' ? 'vid-' : 'img-') + h + ext
    mkdirSync(根, { recursive: true })
    const 目标 = join(根, 存名)
    if (!existsSync(目标)) {
      const tmp = 目标 + '.tmp'
      writeFileSync(tmp, 字节)
      renameSync(tmp, 目标)
    }
    记(`上传 ${kind} ${原名} → ${存名}（${Math.round(字节.length / 1024)}KB）`)
    const 尺寸 = kind === 'image' ? 读图尺寸(目标) : {}
    发JSON(res, 200, { ok: true, name: 存名, size: 字节.length, ...尺寸 })
    return
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && p === '/dsh-bg/media') {
    const n = url.searchParams.get('name') || ''
    if (!名字.test(n)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('not found')
      return
    }
    const 文件 = join(根, n)
    if (!existsSync(文件)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('not found')
      return
    }
    const ext = extname(n).toLowerCase()
    const type = 图类[ext] || 视频类[ext] || 'application/octet-stream'
    const st = statSync(文件)
    const 总 = st.size
    let start = 0
    let end = 总 - 1
    let status = 200
    const range = req.headers.range
    if (typeof range === 'string') {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
      if (m && (m[1] !== '' || m[2] !== '')) {
        if (m[1] === '') {
          start = Math.max(0, 总 - Number(m[2]))
        } else {
          start = Number(m[1])
          if (m[2] !== '') end = Math.min(总 - 1, Number(m[2]))
        }
        if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= 总) {
          res.writeHead(416, { 'content-range': 'bytes */' + 总 })
          res.end()
          return
        }
        status = 206
      }
    }
    const headers = {
      'content-type': type,
      'accept-ranges': 'bytes',
      'content-length': end - start + 1,
      'cache-control': 'private, max-age=86400',
    }
    if (status === 206) headers['content-range'] = `bytes ${start}-${end}/${总}`
    res.writeHead(status, headers)
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    const 流 = createReadStream(文件, { start, end })
    流.on('error', () => { try { res.destroy() } catch {} })
    流.pipe(res)
    return
  }

  if (req.method === 'POST' && p === '/dsh-bg/we-export') {
    // 2026-12-24：导出到 Wallpaper Engine（myprojects\dsh-bg）。请求体可以带一份 state，
    // 先落盘再导，免得设置窗里刚拖完滑块（350ms 防抖）就点导出时用的还是旧配置。
    try {
      try {
        const 体 = await 读请求体(req, 1024 * 1024)
        if (体 && 体.length > 0) {
          const raw = JSON.parse(体.toString('utf8'))
          if (raw && typeof raw === 'object' && !Array.isArray(raw)) 写配置(规整状态(raw))
        }
      } catch {}
      const r = 导出壁纸({ 根, 状态: 读配置() })
      记(`导出到 Wallpaper Engine：${r.title} → ${r.dir}（预览 ${r.preview || '无'}，${Math.round(r.bytes / 1024)}KB）`)
      发JSON(res, 200, r)
    } catch (e) {
      记(`导出到 Wallpaper Engine 失败：${String((e && e.message) || e)}`)
      发JSON(res, 400, { ok: false, error: String((e && e.message) || e) })
    }
    return
  }

  if (req.method === 'GET' && p === '/dsh-bg/star-bg') {
    try {
      const 字节 = readFileSync(星图文件)
      res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': 字节.length, 'cache-control': 'private, max-age=86400' })
      res.end(字节)
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('not found')
    }
    return
  }

  发JSON(res, 404, { ok: false, error: 'not found' })
}

export function apply(ctx) {
  try {
    if (typeof ctx.inject === 'function') {
      ctx.inject(['webServer'], (webCtx) => {
        webCtx.effect(() => webCtx.webServer.register({
          kind: 'prefix',
          path: '/dsh-bg',
          handler: async (req, res) => {
            // 鉴权交给 webServer 自己的路由闸（0.2.2-rc.3 没有 connection.requestRejection；
            // 之前照新版插件抄的围栏会一律 503，2026-12-19 22:59 实测后去掉）。
            try {
              await 处理(req, res)
            } catch (e) {
              记(`处理 ${req.method} ${req.url} 出错：${String((e && e.stack) || e)}`)
              try { 发JSON(res, 500, { ok: false, error: String((e && e.message) || e) }) } catch {}
            }
          },
        }), 'dsh-bg: web api')
      })
    }
  } catch (e) {
    记(`注册 web 路由失败：${String((e && e.stack) || e)}`)
  }
  记('［apply］dsh-bg 宿主半边已起')
}