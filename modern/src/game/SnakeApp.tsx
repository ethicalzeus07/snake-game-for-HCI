import { useEffect, useMemo, useRef, useState } from 'react'
import './game.css'

type Point = { x: number; y: number }

const CANVAS_SIZE = 500
const CELL_SIZE = 50
const GRID = CANVAS_SIZE / CELL_SIZE
const TICK_MS = 250

export function SnakeApp() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const confettiRef = useRef<HTMLCanvasElement | null>(null)
  const [running, setRunning] = useState(false)
  const [score, setScore] = useState(0)
  const [snake, setSnake] = useState<Point[]>([{ x: 8, y: 10 }, { x: 7, y: 10 }, { x: 6, y: 10 }])
  const [food, setFood] = useState<Point>({ x: 12, y: 10 })
  const [specialFood, setSpecialFood] = useState<Point|null>(null)
  const specialTimer = useRef<number|undefined>(undefined)
  const [dir, setDir] = useState<Point>({ x: 1, y: 0 })
  const nextDir = useRef<Point>({ x: 1, y: 0 })
  const dirRef = useRef<Point>({ x: 1, y: 0 })
  
  const [muted, setMuted] = useState<boolean>(() => JSON.parse(localStorage.getItem('snakeMuted') || 'false'))
  const [effects, setEffects] = useState<boolean>(() => {
    const pref = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const saved = localStorage.getItem('snakeEffects')
    return saved ? JSON.parse(saved) && !pref : !pref
  })
  const [highContrast] = useState<boolean>(() => JSON.parse(localStorage.getItem('snakeHighContrast') || 'false'))
  const [paletteIndex, setPaletteIndex] = useState(0)
  const [streak, setStreak] = useState(0)
  const [maxStreak, setMaxStreak] = useState(0)
  const lastEatAt = useRef<number>(0)
  const [showOnboarding, setShowOnboarding] = useState(() => localStorage.getItem('onboardingSeen') !== '1')
  const [welcome, setWelcome] = useState(false)
  const [endData, setEndData] = useState<{score:number,best:number,maxStreak:number}|null>(null)
  const [badges, setBadges] = useState<{bronze:boolean,silver:boolean,gold:boolean,diamond:boolean}>({bronze:false,silver:false,gold:false,diamond:false})

  const ctx = useMemo(() => canvasRef.current?.getContext('2d') ?? null, [canvasRef.current])
  const confetti = useMemo(() => confettiRef.current?.getContext('2d') ?? null, [confettiRef.current])

  useEffect(() => {
    draw()
  })

  useEffect(() => {
    if (!running) return
    const id = setInterval(tick, TICK_MS)
    return () => clearInterval(id)
  }, [running, snake, dir, food])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp') queueDir(0, -1)
      else if (e.key === 'ArrowDown') queueDir(0, 1)
      else if (e.key === 'ArrowLeft') queueDir(-1, 0)
      else if (e.key === 'ArrowRight') queueDir(1, 0)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Keep a live reference of the current direction to avoid stale closures in key handlers
  useEffect(() => { dirRef.current = dir }, [dir])

  function start() {
    setSnake([{ x: 8, y: 10 }, { x: 7, y: 10 }, { x: 6, y: 10 }])
    setFood(randomFood([{ x: 8, y: 10 }, { x: 7, y: 10 }, { x: 6, y: 10 }]))
    setSpecialFood(null)
    setDir({ x: 1, y: 0 })
    nextDir.current = { x: 1, y: 0 }
    setScore(0)
    setRunning(true)
    setStreak(0)
    setMaxStreak(0)
    lastEatAt.current = 0
    setEndData(null)
    // Reset badges for each new game
    setBadges({bronze:false,silver:false,gold:false,diamond:false})
  }

  function queueDir(x: number, y: number) {
    // Block 180° reversals at all times using the latest direction
    const current = dirRef.current
    if (x === -current.x && y === -current.y) return
    nextDir.current = { x, y }
  }

  function tick() {
    setDir(() => ({ ...nextDir.current }))
    setSnake(prev => {
      const head = prev[0]
      const newHead = { x: head.x + nextDir.current.x, y: head.y + nextDir.current.y }
      // wrap
      if (newHead.x < 0) newHead.x = GRID - 1
      if (newHead.y < 0) newHead.y = GRID - 1
      if (newHead.x >= GRID) newHead.x = 0
      if (newHead.y >= GRID) newHead.y = 0

      const eating = newHead.x === food.x && newHead.y === food.y
      const specialEating = specialFood && newHead.x === specialFood.x && newHead.y === specialFood.y
      const nextSnake = [newHead, ...prev]
      if (specialEating) {
        onEatSpecial(newHead)
      } else if (eating) {
        onEat(newHead, nextSnake)
      } else {
        nextSnake.pop()
      }
      return nextSnake
    })
    // self collision
    setSnake(s => {
      const [h, ...rest] = s
      if (rest.some(p => p.x === h.x && p.y === h.y)) {
        gameOver()
      }
      return s
    })
  }

  function onEat(head: Point, nextSnake: Point[]) {
    setScore(s => {
      const ns = s + 2
      // Check badges in real-time during gameplay
      checkBadgesRealTime(ns)
      if (ns % 5 === 0) {
        if (effects) {
          launchConfetti(500)
          if (navigator.vibrate) navigator.vibrate(30)
        }
        launchGraffiti()
        showToast(`Milestone ${ns}!${streak>=2?`  Streak x${streak}`:''}`)
        milestoneSound()
      }
      if (ns % 15 === 0) launchSparkles(2000)
      if (ns % 10 === 0) setPaletteIndex(p => (p + 1) % palettes.length)
      return ns
    })
    setFood(randomFood(nextSnake))
    eatSound()
    floatUp('+2', head)
    const now = performance.now()
    if (now - lastEatAt.current <= 5000) setStreak(v => v + 1)
    else setStreak(1)
    lastEatAt.current = now
    setMaxStreak(m => Math.max(m, (now - lastEatAt.current <= 5000) ? streak+1 : 1))
    maybeSpawnSpecial()
  }

  function onEatSpecial(head: Point) {
    setSpecialFood(null)
    if (specialTimer.current) { clearTimeout(specialTimer.current); specialTimer.current = undefined }
    setScore(s => {
      const ns = s + 20
      // Check badges in real-time during gameplay
      checkBadgesRealTime(ns)
      if (ns % 5 === 0) {
        if (effects) {
          launchConfetti(500)
          if (navigator.vibrate) navigator.vibrate(30)
        }
        launchGraffiti()
        showToast(`Milestone ${ns}!${streak>=2?`  Streak x${streak}`:''}`)
        milestoneSound()
      }
      if (ns % 15 === 0) launchSparkles(2000)
      if (ns % 10 === 0) setPaletteIndex(p => (p + 1) % palettes.length)
      return ns
    })
    eatSound()
    floatUp('+20', head)
  }

  function randomFood(body: Point[]): Point {
    while (true) {
      const x = Math.floor(Math.random() * GRID)
      const y = Math.floor(Math.random() * GRID)
      if (!body.some(p => p.x === x && p.y === y)) return { x, y }
    }
  }

  function maybeSpawnSpecial(){
    if(specialFood || specialTimer.current) return
    if(Math.random() < 0.35){
      const body = snake
      let p:Point
      while(true){
        const x = Math.floor(Math.random()*GRID); const y = Math.floor(Math.random()*GRID)
        if(!body.some(b=>b.x===x&&b.y===y) && !(food.x===x&&food.y===y)){ p={x,y}; break }
      }
      setSpecialFood(p)
      specialTimer.current = window.setTimeout(()=>{ setSpecialFood(null); specialTimer.current=undefined }, 6000)
    }
  }

  function draw() {
    if (!ctx) return
    ctx.fillStyle = '#0b0b0b'
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE)
    // Grid
    ctx.strokeStyle = 'rgba(255,255,255,0.1)'
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let i = 1; i < GRID; i++) {
      const p = i * CELL_SIZE + 0.5
      ctx.moveTo(p, 0); ctx.lineTo(p, CANVAS_SIZE)
      ctx.moveTo(0, p); ctx.lineTo(CANVAS_SIZE, p)
    }
    ctx.stroke()
    // Food
    drawFood(ctx, food, false)
    if (specialFood) drawFood(ctx, specialFood, true)
    // Snake
    ctx.fillStyle = snakeColor()
    for (let i=0;i<snake.length;i++){
      const s = snake[i]
      const x = s.x * CELL_SIZE + 1
      const y = s.y * CELL_SIZE + 1
      const w = CELL_SIZE - 2
      const h = CELL_SIZE - 2
      const grad = ctx.createLinearGradient(x, y, x, y+h)
      grad.addColorStop(0, shade(snakeColor(), 1.2))
      grad.addColorStop(1, shade(snakeColor(), 0.9))
      ctx.fillStyle = grad
      roundRect(ctx, x, y, w, h, Math.max(6, CELL_SIZE*0.3))
      ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 6; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 2
      ctx.fill(); ctx.shadowBlur = 0
      
      // Add patterns after reaching 100 points
      if (score >= 100) {
        drawSnakePattern(ctx, x, y, w, h, i)
      }
      
      if(i===0){
        // head: eyes + highlight
        ctx.fillStyle = 'rgba(255,255,255,0.25)'
        roundRect(ctx, x+w*0.2, y+2, w*0.6, 6, 3); ctx.fill()
        const eyeR = Math.max(2, Math.floor(CELL_SIZE*0.14))
        const off = Math.max(3, Math.floor(CELL_SIZE*0.2))
        const cx = x + w/2, cy = y + h/2
        let ex1=cx+off, ey1=cy, ex2=cx-off, ey2=cy
        if (dir.x === 1) { ex1=cx+off; ey1=cy-off/2; ex2=cx+off; ey2=cy+off/2 }
        else if (dir.x === -1) { ex1=cx-off; ey1=cy-off/2; ex2=cx-off; ey2=cy+off/2 }
        else if (dir.y === 1) { ex1=cx-off/2; ey1=cy+off; ex2=cx+off/2; ey2=cy+off }
        else { ex1=cx-off/2; ey1=cy-off; ex2=cx+off/2; ey2=cy-off }
        drawEye(ctx, ex1, ey1, eyeR); drawEye(ctx, ex2, ey2, eyeR)
      }
    }
  }

  function drawEye(c:CanvasRenderingContext2D, x:number, y:number, r:number){ c.fillStyle='#fff'; c.beginPath(); c.arc(x,y,r,0,Math.PI*2); c.fill(); c.fillStyle='#0b0b0b'; c.beginPath(); c.arc(x,y,r*0.4,0,Math.PI*2); c.fill() }

  function drawSnakePattern(c:CanvasRenderingContext2D, x:number, y:number, w:number, h:number, segmentIndex:number) {
    c.save()
    
    // Create a clipping path to keep patterns within the snake segment
    roundRect(c, x, y, w, h, Math.max(6, CELL_SIZE*0.3))
    c.clip()
    
    // Pattern 1: Dots/Circles - Creates a spotted snake skin effect
    if (score >= 100 && score < 150) {
      c.fillStyle = 'rgba(0,0,0,0.25)'
      const dotSize = Math.max(2, CELL_SIZE * 0.08)
      const spacing = CELL_SIZE * 0.25
      
      // Create a grid of dots with slight offset for organic look
      for (let dx = spacing/2; dx < w; dx += spacing) {
        for (let dy = spacing/2; dy < h; dy += spacing) {
          const offsetX = (Math.sin(segmentIndex + dx*0.1) * 2)
          const offsetY = (Math.cos(segmentIndex + dy*0.1) * 2)
          c.beginPath()
          c.arc(x + dx + offsetX, y + dy + offsetY, dotSize, 0, Math.PI*2)
          c.fill()
        }
      }
    }
    
    // Pattern 2: Diamond scales - More advanced pattern for higher scores
    else if (score >= 150) {
      c.strokeStyle = 'rgba(0,0,0,0.3)'
      c.lineWidth = 1
      const scaleSize = CELL_SIZE * 0.2
      
      // Draw diamond/scale pattern
      for (let dx = 0; dx < w; dx += scaleSize) {
        for (let dy = 0; dy < h; dy += scaleSize) {
          const centerX = x + dx + scaleSize/2
          const centerY = y + dy + scaleSize/2
          const size = scaleSize * 0.4
          
          c.beginPath()
          c.moveTo(centerX, centerY - size/2)
          c.lineTo(centerX + size/2, centerY)
          c.lineTo(centerX, centerY + size/2)
          c.lineTo(centerX - size/2, centerY)
          c.closePath()
          c.stroke()
          
          // Add small dot in center of each scale
          c.fillStyle = 'rgba(0,0,0,0.2)'
          c.beginPath()
          c.arc(centerX, centerY, 1, 0, Math.PI*2)
          c.fill()
        }
      }
    }
    
    c.restore()
  }

  function drawFood(c:CanvasRenderingContext2D, p:Point, special:boolean){
    const x = p.x * CELL_SIZE, y = p.y * CELL_SIZE
    const r = Math.max(4, CELL_SIZE*0.25)
    c.save()
    // plate shadow
    c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.ellipse(x+CELL_SIZE/2, y+CELL_SIZE-3, CELL_SIZE*0.35, 4, 0, 0, Math.PI*2); c.fill()
    // body
    const grad = c.createRadialGradient(x+CELL_SIZE/2, y+CELL_SIZE/2, 3, x+CELL_SIZE/2, y+CELL_SIZE/2, CELL_SIZE/2)
    if(special){ grad.addColorStop(0,'#fff7ed'); grad.addColorStop(1,'#f97316') } else { grad.addColorStop(0,'#ccfbf1'); grad.addColorStop(1,'#14b8a6') }
    c.fillStyle = grad
    roundRect(c, x+3, y+3, CELL_SIZE-6, CELL_SIZE-6, r)
    c.fill()
    // sparkle for special
    if(special){ c.fillStyle='#fff'; c.globalAlpha=0.8; c.beginPath(); c.arc(x+CELL_SIZE*0.7, y+CELL_SIZE*0.3, 3, 0, Math.PI*2); c.fill(); c.globalAlpha=1 }
    c.restore()
  }

  function shade(hex:string, k:number){
    const m = hex.match(/^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i)
    if(!m) return hex; const [, r, g, b] = m; const to = (v:string)=>Math.max(0,Math.min(255, Math.round(parseInt(v,16)*k)))
    return `#${to(r).toString(16).padStart(2,'0')}${to(g).toString(16).padStart(2,'0')}${to(b).toString(16).padStart(2,'0')}`
  }

  const palettes = highContrast
    ? ['#1e90ff','#ff8c00','#9932cc','#00fa9a','#ff1493']
    : ['#60a5fa','#f59e0b','#a78bfa','#34d399','#f472b6']
  function snakeColor(){ return palettes[paletteIndex % palettes.length] }
  function roundRect(c:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,r:number){
    const rr = Math.min(r, Math.min(w,h)/2)
    c.beginPath(); c.moveTo(x+rr,y)
    c.arcTo(x+w,y,x+w,y+h,rr); c.arcTo(x+w,y+h,x,y+h,rr)
    c.arcTo(x,y+h,x,y,rr); c.arcTo(x,y,x+w,y,rr); c.closePath()
  }


  // Float-ups
  function floatUp(text:string, at:Point){
    if(!effects) return
    const layer = document.querySelector('.floatLayer') as HTMLDivElement
    if(!layer) return
    const el = document.createElement('div')
    el.className='float'; el.textContent=text
    el.style.left = `${at.x*CELL_SIZE + CELL_SIZE/2 - 6}px`
    el.style.top = `${at.y*CELL_SIZE + CELL_SIZE/2 - 6}px`
    layer.appendChild(el)
    requestAnimationFrame(()=>{ el.style.transform='translateY(-18px)'; el.style.opacity='0' })
    setTimeout(()=>{ el.remove() },400)
  }

  // Toasts
  function showToast(msg:string){
    const root = document.querySelector('.toasts') as HTMLDivElement
    if(!root) return
    const el = document.createElement('div'); el.className='toast'; el.textContent=msg
    root.appendChild(el); setTimeout(()=>el.remove(),800)
  }

  // Audio
  let ac:AudioContext
  function tone(freq:number, ms:number, type:OscillatorType='sine', gain=0.05){
    if(muted) return; if(!('AudioContext' in window)) return
    const AC = (window as Window & typeof globalThis).AudioContext
    ac = ac || new AC()
    const osc = ac.createOscillator(); const g = ac.createGain()
    osc.type=type; osc.frequency.value=freq; g.gain.value=gain
    osc.connect(g).connect(ac.destination); osc.start(); setTimeout(()=>{osc.stop(); osc.disconnect(); g.disconnect()}, ms)
  }
  function eatSound(){ tone(600,60,'square',0.04) }
  function milestoneSound(){ tone(440,120,'sawtooth',0.06) }

  // Confetti
  let confettiRAF:number|undefined
  function launchConfetti(ms:number){
    if(!effects) return
    const c = confetti; const cvs = confettiRef.current; if(!c||!cvs) return
    const start = performance.now()
    const particles = Array.from({length:120},(_,i)=>({
      x:Math.random()*cvs.width,y:-10,vx:(Math.random()-0.5)*2,vy:Math.random()*1+1,size:Math.random()*4+2,
      color:['#fde047','#60a5fa','#fb7185','#34d399','#f472b6'][i%5],rotation:Math.random()*Math.PI,vr:(Math.random()-0.5)*0.2
    }))
    const frame=(t:number)=>{
      const elapsed=t-start; c.clearRect(0,0,cvs.width,cvs.height)
      for(const p of particles){ p.vy+=0.05; p.x+=p.vx; p.y+=p.vy; p.rotation+=p.vr; c.save(); c.translate(p.x,p.y); c.rotate(p.rotation); c.fillStyle=p.color; c.fillRect(-p.size/2,-p.size/2,p.size,p.size); c.restore() }
      if(elapsed<ms) confettiRAF=requestAnimationFrame(frame); else c.clearRect(0,0,cvs.width,cvs.height)
    }
    if(confettiRAF) cancelAnimationFrame(confettiRAF)
    confettiRAF=requestAnimationFrame(frame)
  }

  // Graffiti celebration outside the canvas
  function launchGraffiti(){
    if(!effects) return
    const root = document.body
    for(let i=0;i<24;i++){
      const tag = document.createElement('div')
      tag.className='tag'
      tag.textContent=['YO!','NICE!','GG','SNAKE','+5','HYPE','LFG'][i%7]
      tag.style.color=['#60a5fa','#fb7185','#34d399','#fde047','#f472b6'][i%5]
      const x = Math.random()*window.innerWidth
      const y = Math.random()*window.innerHeight
      const dx = (Math.random()-0.5)*120
      const dy = -60 - Math.random()*120
      tag.style.setProperty('--x', x+'px')
      tag.style.setProperty('--y', y+'px')
      tag.style.setProperty('--dx', dx+'px')
      tag.style.setProperty('--dy', dy+'px')
      tag.style.animation='tagFly 900ms ease forwards'
      root.appendChild(tag)
      setTimeout(()=>tag.remove(), 1000)
    }
  }

  function launchSparkles(ms:number){
    if(!effects) return
    const colors = ['#60a5fa','#f472b6','#34d399','#fde047','#fb7185','#a78bfa']
    const end = Date.now()+ms
    const shoot=()=>{
      const batch = 30
      for(let i=0;i<batch;i++){
        const sp = document.createElement('div')
        sp.className='spark'
        sp.style.color = colors[i%colors.length]
        const x = Math.random()*window.innerWidth
        const y = Math.random()*window.innerHeight
        const dx = (Math.random()-0.5)*240
        const dy = -80 - Math.random()*220
        sp.style.setProperty('--x', x+'px')
        sp.style.setProperty('--y', y+'px')
        sp.style.setProperty('--dx', dx+'px')
        sp.style.setProperty('--dy', dy+'px')
        sp.style.animation = 'sparkleFly 900ms ease forwards'
        document.body.appendChild(sp)
        setTimeout(()=>sp.remove(), 1000)
      }
      if(Date.now()<end) setTimeout(shoot, 120)
    }
    shoot()
  }

  // Welcome-back banner
  useEffect(()=>{
    const last = Number(localStorage.getItem('lastPlayAt')||'0');
    if(last){ const hours=(Date.now()-last)/3600000; if(hours>=24 && hours<=48) setWelcome(true) }
    localStorage.setItem('lastPlayAt', String(Date.now()))
  },[])

  // Badge unlock checking - real-time during current game
  function checkBadgesRealTime(currentScore: number) {
    const next = { ...badges }
    if (!next.bronze && currentScore >= 50) { next.bronze = true; showToast('🎉 Bronze badge unlocked! 🥉'); launchSparkles(1500) }
    if (!next.silver && currentScore >= 100) { next.silver = true; showToast('🎉 Silver badge unlocked! 🥈'); launchSparkles(1500) }
    if (!next.gold && currentScore >= 150) { next.gold = true; showToast('🎉 Gold badge unlocked! 🥇'); launchSparkles(1500) }
    if (!next.diamond && currentScore >= 200) { next.diamond = true; showToast('🎉 Diamond badge unlocked! 💎'); launchSparkles(2000) }
    if (next.bronze!==badges.bronze || next.silver!==badges.silver || next.gold!==badges.gold || next.diamond!==badges.diamond){ 
      setBadges(next)
      // Don't persist badges - they reset each game
    }
  }

  // End screen
  function gameOver(){
    setRunning(false)
    const best = Math.max(Number(localStorage.getItem('bestScore')||'0'), score)
    localStorage.setItem('bestScore', String(best))
    setEndData({score, best, maxStreak})
  }

  return (
    <div className="shell">
      {welcome && (
        <div className="banner">
          <span>Welcome back. Warm-up round?</span>
          <button className="secondary" onClick={()=>{setWelcome(false); start()}}>Start</button>
        </div>
      )}
      <header className="hud">
        <div className="left">
          <button className="icon" onClick={()=>setEffects(e=>{localStorage.setItem('snakeEffects', JSON.stringify(!e)); return !e})}>{effects?'✨':'⛔️'}</button>
          <button className="icon" onClick={()=>setMuted(m=>{localStorage.setItem('snakeMuted', JSON.stringify(!m)); return !m})}>{muted?'🔇':'🔊'}</button>
        </div>
        <div>Score: {score}</div>
        <button className="primary" onClick={()=> running ? setRunning(false) : start()}>{running?'Pause':'Start'}</button>
      </header>
      <div className="gameArea">
        <div className="stage">
        <canvas ref={canvasRef} width={CANVAS_SIZE} height={CANVAS_SIZE} />
        <canvas ref={confettiRef} className="confetti" width={CANVAS_SIZE} height={CANVAS_SIZE} />
          <div className="overlay">
            <div className="toasts" />
            <div className="floatLayer" />
          </div>
        </div>
        <div className="badgeCanvas">
          <div className="badgeTitle">Achievements</div>
          <div className={`badgeItem ${badges.bronze ? 'unlocked' : 'locked'}`}>
            <div className={`badgeIcon bronze ${badges.bronze ? '' : 'locked'}`}>🥉</div>
            <div className="badgeText">Bronze<br/><span className="score">50 points</span></div>
          </div>
          <div className={`badgeItem ${badges.silver ? 'unlocked' : 'locked'}`}>
            <div className={`badgeIcon silver ${badges.silver ? '' : 'locked'}`}>🥈</div>
            <div className="badgeText">Silver<br/><span className="score">100 points</span></div>
          </div>
          <div className={`badgeItem ${badges.gold ? 'unlocked' : 'locked'}`}>
            <div className={`badgeIcon gold ${badges.gold ? '' : 'locked'}`}>🥇</div>
            <div className="badgeText">Gold<br/><span className="score">150 points</span></div>
          </div>
          <div className={`badgeItem ${badges.diamond ? 'unlocked' : 'locked'}`}>
            <div className={`badgeIcon diamond ${badges.diamond ? '' : 'locked'}`}>💎</div>
            <div className="badgeText">Diamond<br/><span className="score">200 points</span></div>
          </div>
        </div>
      </div>
      {!running && showOnboarding && (
        <div className="modal">
          <div className="card modal">
            <h2>How to Play</h2>
            <p>Use arrow keys or tap the D-pad. Eat food to grow. Avoid yourself.</p>
            <p><strong>Goal:</strong> hit your first 5-point milestone.</p>
            <button className="primary" onClick={()=>{setShowOnboarding(false); localStorage.setItem('onboardingSeen','1'); start()}}>Start</button>
          </div>
        </div>
      )}
      {endData && (
        <div className="end">
          <div className="card end">
            <h2>Game Over</h2>
            <p>Score: <strong>{endData.score}</strong></p>
            <p>Best: <strong>{endData.best}</strong></p>
            <p>Max Streak: <strong>{endData.maxStreak}</strong></p>
            <button className="primary" onClick={()=>{setEndData(null); start()}}>Play again</button>
            <div className="note">Reach the next milestone in one run.</div>
          </div>
        </div>
      )}
    </div>
  )

  return (
    <div style={{ display: 'grid', gap: 12, width: 560 }}>
      <header style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
        <div>Score: {score}</div>
        <button onClick={() => (running ? setRunning(false) : start())}>{running ? 'Pause' : 'Start'}</button>
      </header>
      <div style={{ background:'#1a1a1a', padding:12, borderRadius:12, display:'grid', placeItems:'center' }}>
        <canvas ref={canvasRef} width={CANVAS_SIZE} height={CANVAS_SIZE} />
      </div>
    </div>
  )
}


