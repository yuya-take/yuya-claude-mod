// 端末の画面に映した惑星の地平線を、やわらかく。
// 線は細くして端を丸め、星も目盛りも丸い点に。光は何枚も重ねて、ふちをにじませる。
// 空は暗い緑灰色。上のほうにうっすら藤色、地平線の右に桃色の夜明け。
// 動きはどれもゆっくり: 降りてくる光の帯、カーソル、メーター、オシロの光点、照準の点線の輪。
// 文字は使わない（フォントを埋め込めないので、ログの行は角の丸い短い棒で描く）。

const SAGE = '#9ccdbb'
const MIST = '#e6efe9'
const PEACH = '#f2c6a8'
const LILAC = '#b9b0e0'

// 惑星の中心は画面のずっと下。頂点が (1050, 700) に来る。
const PLANET = { cx: 1050, cy: 2350, r: 1650 }
// 経線が集まる点。地平線の少し上に置くと、地面が向こうへ丸く落ちて見える。
const VANISH = { x: 1050, y: 540 }

function makeRandom(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648
    return s / 2147483648
  }
}

const n1 = (value: number) => Math.round(value * 10) / 10

// x での地平線の高さ。
const limbY = (x: number) => PLANET.cy - Math.sqrt(PLANET.r * PLANET.r - (x - PLANET.cx) * (x - PLANET.cx))

// 星: 小さな丸い点。地平線に近いほど少なく。
function makeStars(count: number): string[] {
  const rand = makeRandom(41)
  const stars: string[] = []
  while (stars.length < count) {
    const x = Math.round(rand() * 1600)
    const y = Math.round(40 + Math.pow(rand(), 1.5) * 660)
    const r = n1(0.7 + rand() * rand() * 1.2)
    const opacity = (0.25 + rand() * 0.45).toFixed(2)
    if (y < limbY(x) - 14) {
      stars.push(`<circle cx="${x}" cy="${y}" r="${r}" opacity="${opacity}"/>`)
    }
  }
  return stars
}

// 明るい星をいくつか。まわりに淡い暈（かさ）をつける。
function makeBrightStars(): string {
  const rand = makeRandom(83)
  const parts: string[] = []
  while (parts.length < 6) {
    const x = Math.round(160 + rand() * 1280)
    const y = Math.round(90 + rand() * 360)
    if (y < limbY(x) - 80) {
      parts.push(`<circle cx="${x}" cy="${y}" r="9" fill="url(#halo)"/><circle cx="${x}" cy="${y}" r="1.6"/>`)
    }
  }
  return parts.join('')
}

// 緯線: 中心が同じ円を、手前（下）ほど間隔を広げて。
const latitudes = [10, 26, 48, 78, 116, 164, 222, 292, 372]
  .map(d => `<circle cx="${PLANET.cx}" cy="${PLANET.cy}" r="${PLANET.r - d}"/>`)
  .join('')

// 経線: 消失点から下の縁へ。惑星の円で切り抜く。
const meridians = Array.from({ length: 21 }, (_, i) => i - 10)
  .map(k => `<path d="M${VANISH.x} ${VANISH.y}L${VANISH.x + k * 190} 1100"/>`)
  .join('')

// 目盛り: 上と左の縁に、丸い点を並べる。長さ 0 の線を丸い端で描くと点になる。
function makeRulers(): { small: string; large: string } {
  const small: string[] = []
  const large: string[] = []
  for (let x = 160; x <= 1440; x += 20) {
    ;(x % 100 === 0 ? large : small).push(`M${x} 40h0`)
  }
  for (let y = 160; y <= 840; y += 20) {
    ;(y % 100 === 0 ? large : small).push(`M40 ${y}h0`)
  }
  return { small: small.join(''), large: large.join('') }
}

// 左上のログ: 文字の代わりに、語の長さの角の丸い棒を並べる。最後の行の末尾にカーソル。
function makeLog(): { lines: string; cursorX: number; cursorY: number } {
  const rand = makeRandom(7)
  const parts: string[] = []
  let cursorX = 0
  let cursorY = 0
  for (let i = 0; i < 7; i++) {
    const y = 84 + i * 18
    let x = 88
    const words = 2 + Math.floor(rand() * 4)
    for (let w = 0; w < words; w++) {
      const length = 12 + Math.round(rand() * 54)
      parts.push(`<rect x="${x}" y="${y}" width="${length}" height="6" rx="3"/>`)
      x += length + 8
    }
    cursorX = x
    cursorY = y - 4
  }
  return { lines: parts.join(''), cursorX, cursorY }
}

// 行頭のプロンプト記号（›）。
const prompts = Array.from({ length: 7 }, (_, i) => `M73 ${84 + i * 18}l5 3l-5 3`).join('')

// 右下のメーター: 角の丸い棒が、それぞれの速さでゆっくり伸び縮みする。
function makeMeters(): string {
  const rand = makeRandom(19)
  return Array.from({ length: 18 }, (_, i) => {
    const height = 18 + Math.round(rand() * 56)
    const duration = (4 + rand() * 4).toFixed(1)
    const delay = (-rand() * 6).toFixed(1)
    return `<rect class="meter" x="${1290 + i * 11}" y="${934 - height}" width="6" height="${height}" rx="3" style="animation-duration:${duration}s;animation-delay:${delay}s"/>`
  }).join('')
}

// 左下のオシロ: ゆるく揺れる波形の上を、明るい点が流れる。
function makeWave(): string {
  const points: string[] = []
  for (let x = 72; x <= 392; x += 4) {
    const t = (x - 72) / 320
    const y = 930 - Math.sin(x / 16) * 10 * Math.sin(t * Math.PI) - Math.sin(x / 7) * 1.5
    points.push(`${x === 72 ? 'M' : 'L'}${x} ${n1(y)}`)
  }
  return points.join('')
}

const stars = makeStars(70)
const log = makeLog()
const wave = makeWave()
const rulers = makeRulers()

// 照準は地平線の上、右寄りに。
const TARGET = { x: 1250, y: Math.round(limbY(1250)) }
// 衛星は空の左、軌道の楕円の上。
const ORBIT = { cx: 1050, cy: 780, rx: 980, ry: 150 }
const SAT = { x: 360, y: n1(ORBIT.cy - ORBIT.ry * Math.sqrt(1 - Math.pow((360 - ORBIT.cx) / ORBIT.rx, 2))) }

export const SCENE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
<defs>
<radialGradient id="sky" cx="800" cy="620" r="1100" gradientUnits="userSpaceOnUse">
<stop offset="0" stop-color="#1d2a26"/>
<stop offset="0.5" stop-color="#141e1b"/>
<stop offset="1" stop-color="#0e1513"/>
</radialGradient>
<linearGradient id="lilac" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="${LILAC}" stop-opacity="0.07"/>
<stop offset="0.55" stop-color="${LILAC}" stop-opacity="0"/>
</linearGradient>
<pattern id="dots" width="32" height="32" patternUnits="userSpaceOnUse">
<circle cx="16" cy="16" r="1" fill="${SAGE}" fill-opacity="0.08"/>
</pattern>
<radialGradient id="halo">
<stop offset="0" stop-color="${MIST}" stop-opacity="0.32"/>
<stop offset="1" stop-color="${MIST}" stop-opacity="0"/>
</radialGradient>
<radialGradient id="warm-sky">
<stop offset="0" stop-color="${PEACH}" stop-opacity="0.07"/>
<stop offset="1" stop-color="${PEACH}" stop-opacity="0"/>
</radialGradient>
<radialGradient id="haze" cx="${PLANET.cx}" cy="${PLANET.cy}" r="${PLANET.r + 300}" gradientUnits="userSpaceOnUse">
<stop offset="0.84" stop-color="${SAGE}" stop-opacity="0"/>
<stop offset="0.846" stop-color="${SAGE}" stop-opacity="0.1"/>
<stop offset="0.92" stop-color="${SAGE}" stop-opacity="0.035"/>
<stop offset="1" stop-color="${SAGE}" stop-opacity="0"/>
</radialGradient>
<radialGradient id="body" cx="${PLANET.cx}" cy="${PLANET.cy - PLANET.r + 60}" r="1000" gradientUnits="userSpaceOnUse">
<stop offset="0" stop-color="#1b2a25"/>
<stop offset="0.45" stop-color="#131d1a"/>
<stop offset="1" stop-color="#0e1513"/>
</radialGradient>
<linearGradient id="grid-fade" x1="0" y1="700" x2="0" y2="1000" gradientUnits="userSpaceOnUse">
<stop offset="0" stop-color="${SAGE}" stop-opacity="0.025"/>
<stop offset="1" stop-color="${SAGE}" stop-opacity="0.24"/>
</linearGradient>
<clipPath id="planet">
<circle cx="${PLANET.cx}" cy="${PLANET.cy}" r="${PLANET.r}"/>
</clipPath>
<linearGradient id="beam" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="${SAGE}" stop-opacity="0"/>
<stop offset="0.5" stop-color="${MIST}" stop-opacity="0.045"/>
<stop offset="1" stop-color="${SAGE}" stop-opacity="0"/>
</linearGradient>
<pattern id="scanlines" width="4" height="4" patternUnits="userSpaceOnUse">
<rect width="4" height="1" fill="#000000" fill-opacity="0.06"/>
</pattern>
<radialGradient id="vignette" cx="800" cy="500" r="960" gradientUnits="userSpaceOnUse">
<stop offset="0.55" stop-color="#000000" stop-opacity="0"/>
<stop offset="1" stop-color="#000000" stop-opacity="0.32"/>
</radialGradient>
<radialGradient id="dawn">
<stop offset="0" stop-color="${PEACH}" stop-opacity="0.2"/>
<stop offset="0.4" stop-color="${PEACH}" stop-opacity="0.08"/>
<stop offset="1" stop-color="${PEACH}" stop-opacity="0"/>
</radialGradient>
</defs>
<style>
.line { fill: none; stroke: ${SAGE}; stroke-linecap: round; stroke-linejoin: round; }
.fill { fill: ${SAGE}; }
.tw-a { animation: tw 13s ease-in-out infinite alternate; }
.tw-b { animation: tw 17s ease-in-out -6s infinite alternate; }
@keyframes tw { from { opacity: 0.55; } to { opacity: 1; } }
.beam { animation: beam 22s ease-in-out infinite; }
@keyframes beam { from { transform: translateY(-360px); } to { transform: translateY(1000px); } }
.orbit { stroke-dasharray: 0.1 9.9; animation: march 60s linear infinite; }
@keyframes march { from { stroke-dashoffset: 0; } to { stroke-dashoffset: -200; } }
.ring { transform-box: fill-box; transform-origin: center; animation: spin 90s linear infinite; }
@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
.ping { transform-box: fill-box; transform-origin: center; animation: ping 6s ease-out infinite; }
@keyframes ping { from { transform: scale(1); opacity: 0.5; } to { transform: scale(3); opacity: 0; } }
.cursor { animation: cursor 2.6s ease-in-out infinite alternate; }
@keyframes cursor { from { opacity: 0.15; } to { opacity: 0.6; } }
.breathe { animation: breathe 30s ease-in-out infinite alternate; }
@keyframes breathe { from { opacity: 0.65; } to { opacity: 1; } }
.meter { fill: ${SAGE}; transform-box: fill-box; transform-origin: bottom; animation: meter 6s ease-in-out infinite alternate; }
@keyframes meter { from { transform: scaleY(0.35); } to { transform: scaleY(1); } }
.trace { stroke-dasharray: 60 420; animation: trace 8s ease-in-out infinite; }
@keyframes trace { from { stroke-dashoffset: 480; } to { stroke-dashoffset: 0; } }
</style>
<!-- sky: green gray, a faint lilac at the top, a dot grid -->
<rect x="0" y="0" width="1600" height="1000" fill="url(#sky)"/>
<rect x="0" y="0" width="1600" height="1000" fill="url(#lilac)"/>
<rect x="0" y="0" width="1600" height="1000" fill="url(#dots)"/>
<!-- a broad warm wash over the right of the horizon -->
<ellipse cx="${TARGET.x}" cy="${TARGET.y - 60}" rx="900" ry="320" fill="url(#warm-sky)"/>
<!-- stars -->
<g class="stars" fill="${MIST}">
<g class="tw-a">${stars.slice(0, 35).join('')}</g>
<g class="tw-b">${stars.slice(35).join('')}${makeBrightStars()}</g>
</g>
<!-- a dotted orbit and a satellite -->
<ellipse class="line orbit" cx="${ORBIT.cx}" cy="${ORBIT.cy}" rx="${ORBIT.rx}" ry="${ORBIT.ry}" stroke-opacity="0.32" stroke-width="1.8"/>
<g transform="translate(${SAT.x} ${SAT.y})">
<circle r="12" fill="url(#halo)"/>
<circle class="line ping" r="6" stroke-width="1"/>
<circle r="2.6" fill="${MIST}" opacity="0.85"/>
</g>
<!-- glow above the limb -->
<circle cx="${PLANET.cx}" cy="${PLANET.cy}" r="${PLANET.r + 300}" fill="url(#haze)"/>
<!-- planet in wireframe -->
<circle cx="${PLANET.cx}" cy="${PLANET.cy}" r="${PLANET.r}" fill="url(#body)"/>
<g clip-path="url(#planet)" fill="none" stroke="url(#grid-fade)" stroke-width="1" stroke-linecap="round">
${latitudes}
${meridians}
</g>
<!-- the limb: many faint strokes, so the glow fades out softly -->
<g class="line">
<circle cx="${PLANET.cx}" cy="${PLANET.cy}" r="${PLANET.r}" stroke-width="56" stroke-opacity="0.02"/>
<circle cx="${PLANET.cx}" cy="${PLANET.cy}" r="${PLANET.r}" stroke-width="28" stroke-opacity="0.035"/>
<circle cx="${PLANET.cx}" cy="${PLANET.cy}" r="${PLANET.r}" stroke-width="12" stroke-opacity="0.06"/>
<circle cx="${PLANET.cx}" cy="${PLANET.cy}" r="${PLANET.r}" stroke-width="5" stroke-opacity="0.12"/>
<circle cx="${PLANET.cx}" cy="${PLANET.cy}" r="${PLANET.r}" stroke-width="2" stroke-opacity="0.22"/>
<circle cx="${PLANET.cx}" cy="${PLANET.cy}" r="${PLANET.r}" stroke="${MIST}" stroke-width="1.2" stroke-opacity="0.42"/>
</g>
<!-- a warm glow where the light comes over the limb -->
<ellipse class="breathe" cx="${TARGET.x}" cy="${TARGET.y}" rx="640" ry="120" fill="url(#dawn)"/>
<!-- target on the horizon: a dotted ring, round corners, a curved leader to a readout -->
<g transform="translate(${TARGET.x} ${TARGET.y})" class="line" stroke-width="1.4">
<circle class="ring" r="34" stroke-width="2.4" stroke-dasharray="0.1 8" stroke-opacity="0.55"/>
<circle r="18" stroke-width="1" stroke-opacity="0.22"/>
<path d="M-54 -26V-34A12 12 0 0 1 -42 -46H-34M34 -46H42A12 12 0 0 1 54 -34V-26M54 26V34A12 12 0 0 1 42 46H34M-34 46H-42A12 12 0 0 1 -54 34V26" stroke-opacity="0.55"/>
<path d="M-10 0h-8M10 0h8M0 -10v-8M0 10v8" stroke="${MIST}" stroke-opacity="0.45"/>
<circle r="2.2" fill="${MIST}" stroke="none" opacity="0.7"/>
</g>
<path class="line" d="M${TARGET.x + 40} ${TARGET.y - 40}Q${TARGET.x + 66} ${TARGET.y - 96} ${TARGET.x + 120} ${TARGET.y - 96}H${TARGET.x + 260}" stroke-opacity="0.35" stroke-width="1"/>
<g class="fill" opacity="0.42">
<rect x="${TARGET.x + 120}" y="${TARGET.y - 122}" width="74" height="6" rx="3"/>
<rect x="${TARGET.x + 202}" y="${TARGET.y - 122}" width="38" height="6" rx="3"/>
<rect x="${TARGET.x + 120}" y="${TARGET.y - 108}" width="46" height="6" rx="3"/>
<rect x="${TARGET.x + 174}" y="${TARGET.y - 108}" width="68" height="6" rx="3"/>
</g>
<!-- frame: round corners and dotted rulers -->
<g class="line" stroke-width="1.6" stroke-opacity="0.42">
<path d="M36 120V64A28 28 0 0 1 64 36H120M1480 36H1536A28 28 0 0 1 1564 64V120M1564 880V936A28 28 0 0 1 1536 964H1480M120 964H64A28 28 0 0 1 36 936V880"/>
</g>
<g class="line" stroke-opacity="0.3">
<path d="${rulers.small}" stroke-width="2"/>
<path d="${rulers.large}" stroke-width="3.4"/>
</g>
<!-- log lines and the cursor -->
<path class="line" d="${prompts}" stroke-opacity="0.45" stroke-width="1.6"/>
<g class="fill" opacity="0.28">${log.lines}</g>
<rect class="fill cursor" x="${log.cursorX}" y="${log.cursorY}" width="9" height="14" rx="2"/>
<!-- oscilloscope -->
<path class="line" d="${wave}" stroke-opacity="0.24" stroke-width="1.2"/>
<path class="line trace" d="${wave}" stroke="${MIST}" stroke-opacity="0.55" stroke-width="2.2"/>
<path class="line" d="M72 952H392" stroke-opacity="0.15" stroke-width="1"/>
<!-- meters -->
<g opacity="0.45">${makeMeters()}</g>
<path class="line" d="M1286 940H1494" stroke-opacity="0.25" stroke-width="1"/>
<!-- a soft band of light drifting down, faint scanlines, the dark edge of the tube -->
<rect class="beam" x="0" y="0" width="1600" height="360" fill="url(#beam)"/>
<rect x="0" y="0" width="1600" height="1000" fill="url(#scanlines)"/>
<rect x="0" y="0" width="1600" height="1000" fill="url(#vignette)"/>
</svg>`
