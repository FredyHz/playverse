// Vista del ajedrez: carga el tablero 3D (con respaldo 2D), pantalla, panel, ventana final y sonidos.
const CHV = {
  state: 'idle', err: '', B: null, ctl: null, canGrab: null, pending: null, _p: null, viewKey: null, modalClosed: false, redraw: null,
  init() {
    this._samplesLoad();
    if (this._p) return this._p;
    this.state = 'loading';
    this._p = (async () => {
      try {
        const c = document.createElement('canvas');
        if (!(c.getContext('webgl2') || c.getContext('webgl'))) throw new Error('WebGL no disponible');
        const stage = async (name, fn) => { try { return await fn(); } catch (e) { throw new Error(name + ' → ' + ((e && e.message) || e)); } };
        await stage('Three.js (CDN)', () => import('three'));
        await stage('OrbitControls', () => import('three/addons/controls/OrbitControls.js'));
        await stage('RoomEnvironment', () => import('three/addons/environments/RoomEnvironment.js'));
        const mod = await stage('chess3d.js', () => import('/js/chess3d.js'));
        this.B = await stage('crear el tablero', () => mod.createBoard({
          quality: S.chq || 'auto', onSquare: sq => { if (CHV.ctl) CHV.ctl(sq); }, canGrab: sq => !!(CHV.canGrab && CHV.canGrab(sq)),
          onDestroy: () => { CHV.B = null; CHV._p = null; CHV.state = 'idle'; CHV.viewKey = null; },
        }));
        this.state = '3d';
      } catch (e) { console.warn('Tablero 3D no disponible, se usa el 2D:', e); this.err = String((e && e.message) || e); this.state = '2d'; }
      return this.state;
    })();
    return this._p;
  },
  /* ---- Sonidos de piezas de madera ----
     Sintetizados: golpe seco (ruido filtrado) + resonancia no armónica de la madera + cuerpo grave del tablero
     + una leve reverberación de sala. Si existe /sounds/chess/manifest.json se usan grabaciones reales. */
  ctx() { if (!S.snd) return null; try { AC = AC || new AudioContext(); if (AC.state === 'suspended') AC.resume(); return AC; } catch (e) { return null; } },
  _noise(c) { if (!c._pvn) { const len = Math.floor(c.sampleRate * 0.3), b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; c._pvn = b; } return c._pvn; },
  _bus(c) {
    if (!c._pvb) {
      const inp = c.createGain(), comp = c.createDynamicsCompressor(), out = c.createGain(), dl = c.createDelay(0.1), fb = c.createGain(), lp = c.createBiquadFilter();
      comp.threshold.value = -10; comp.knee.value = 0; comp.ratio.value = 8; comp.attack.value = 0.001; comp.release.value = 0.08; out.gain.value = 0.72; dl.delayTime.value = 0.021; fb.gain.value = 0.22; lp.type = 'lowpass'; lp.frequency.value = 1800;
      inp.connect(comp); comp.connect(out); out.connect(c.destination); comp.connect(dl); dl.connect(lp); lp.connect(fb); fb.connect(dl); lp.connect(out); c._pvb = inp;
    }
    return c._pvb;
  },
  _hit(c, t, o) {
    const vel = o.vel == null ? 1 : o.vel, p = o.pitch || 1, body = o.body == null ? 1 : o.body, out = c.createGain(); out.gain.value = vel; out.connect(this._bus(c));
    // 1) golpe seco: ruido muy breve filtrado (el "clac" de la madera)
    const n = c.createBufferSource(); n.buffer = this._noise(c); const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2000 * p; bp.Q.value = 0.8;
    const ng = c.createGain(); ng.gain.setValueAtTime(0.0001, t); ng.gain.linearRampToValueAtTime(0.9, t + 0.0015); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    n.connect(bp); bp.connect(ng); ng.connect(out); n.start(t, Math.random() * 0.2); n.stop(t + 0.05);
    // 2) resonancia de la madera: parciales no armónicos que se apagan rápido
    for (const [f, g, d] of [[330, 0.5, 0.12], [780, 0.32, 0.075], [1290, 0.16, 0.05]]) {
      const os = c.createOscillator(); os.type = 'sine'; os.frequency.value = f * p * (0.97 + Math.random() * 0.06);
      const og = c.createGain(); og.gain.setValueAtTime(0.0001, t); og.gain.linearRampToValueAtTime(g * body, t + 0.002); og.gain.exponentialRampToValueAtTime(0.001, t + d);
      os.connect(og); og.connect(out); os.start(t); os.stop(t + d + 0.02);
    }
    // 3) cuerpo grave del tablero
    const th = c.createOscillator(); th.type = 'sine'; th.frequency.setValueAtTime(175 * p, t); th.frequency.exponentialRampToValueAtTime(78 * p, t + 0.08);
    const tg = c.createGain(); tg.gain.setValueAtTime(0.0001, t); tg.gain.linearRampToValueAtTime(0.55 * body, t + 0.003); tg.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    th.connect(tg); tg.connect(out); th.start(t); th.stop(t + 0.16);
  },
  // kind: pick | move | cap | castle | promo | check
  play(kind, c, t0) {
    c = c || this.ctx(); if (!c) return; t0 = t0 == null ? c.currentTime + 0.005 : t0;
    const smp = this._smp && this._smp[kind];
    if (smp && smp.length) { const s = c.createBufferSource(), g = c.createGain(); s.buffer = smp[Math.floor(Math.random() * smp.length)]; s.playbackRate.value = 0.96 + Math.random() * 0.08; g.gain.value = 0.9; s.connect(g); g.connect(this._bus(c)); s.start(t0); return; }
    const r = () => 0.94 + Math.random() * 0.14;
    if (kind === 'pick') this._hit(c, t0, { vel: 0.45, pitch: 1.35 * r(), body: 0.3 });
    else if (kind === 'move') this._hit(c, t0, { vel: 0.8, pitch: r() });
    else if (kind === 'cap') { this._hit(c, t0, { vel: 1, pitch: 0.9 * r() }); this._hit(c, t0 + 0.075, { vel: 0.5, pitch: 1.2 * r(), body: 0.6 }); }
    else if (kind === 'castle') { this._hit(c, t0, { vel: 0.8, pitch: 0.95 * r() }); this._hit(c, t0 + 0.2, { vel: 0.75, pitch: 1.1 * r() }); }
    else if (kind === 'promo') { this._hit(c, t0, { vel: 0.85, pitch: r() }); this._hit(c, t0 + 0.12, { vel: 0.6, pitch: 1.3 * r() }); }
    else if (kind === 'check') { this._hit(c, t0, { vel: 0.9, pitch: r() }); this._hit(c, t0 + 0.14, { vel: 0.55, pitch: 1.55 * r(), body: 0.5 }); }
  },
  sound(k) { this.play(k); },
  moveSound(r, g) { this.play(g.inCheck() ? 'check' : r && r.castle ? 'castle' : r && r.capture ? 'cap' : r && r.promo ? 'promo' : 'move'); },
  // Grabaciones reales opcionales: public/sounds/chess/manifest.json  →  { "move": ["move1.mp3"], "cap": [...], ... }
  _samplesLoad() {
    if (this._sp) return; this._sp = (async () => {
      try {
        const m = await (await fetch('/sounds/chess/manifest.json')).json(), c = this.ctx(); if (!c) return; const out = {};
        for (const [k, files] of Object.entries(m)) { out[k] = []; for (const f of [].concat(files)) { try { out[k].push(await c.decodeAudioData(await (await fetch('/sounds/chess/' + f)).arrayBuffer())); } catch (e) { /* archivo inválido */ } } }
        this._smp = out;
      } catch (e) { /* sin grabaciones: se usa la síntesis */ }
    })();
  },
  /* ---- Pantalla completa (la página entera; en iPhone, que no ofrece la API, se oculta el menú y se llena la ventana) ---- */
  fsOn: false,
  fs() { if (this.fsOn) this.fsExit(); else this.fsEnter(); },
  async fsEnter() {
    this.fsOn = true; document.body.classList.add('chfs'); const el = document.documentElement;
    try { if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' }); else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen(); } catch (e) { /* queda a pantalla completa de la página */ }
    this.fsAfter();
  },
  fsExit() {
    if (!this.fsOn) return; this.fsOn = false; document.body.classList.remove('chfs');
    try { if (document.fullscreenElement) document.exitFullscreen(); else if (document.webkitFullscreenElement) document.webkitExitFullscreen(); } catch (e) { /* ya salió */ }
    this.fsAfter();
  },
  fsAfter() { if (this.redraw) this.redraw(); setTimeout(() => { if (this.B) this.B.resize(); }, 250); },

  /* ---- Notación y capturas en español ---- */
  san(s) { return s.replace(/^[NBRQK]/, c => ({ N: 'C', B: 'A', R: 'T', Q: 'D', K: 'R' }[c])).replace(/=([NBRQ])/, (m, c) => '=' + { N: 'C', B: 'A', R: 'T', Q: 'D' }[c]); },
  caps(g) {
    const init = { p: 8, n: 2, b: 2, r: 2, q: 1 }, V = { p: 1, n: 3, b: 3, r: 5, q: 9 }, L = { p: 'P', n: 'C', b: 'A', r: 'T', q: 'D' };
    const cnt = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } }, mat = { w: 0, b: 0 };
    for (const f of 'abcdefgh') for (let r = 1; r <= 8; r++) { const p = g.get(f + r); if (p && p.type !== 'k') { cnt[p.color][p.type]++; mat[p.color] += V[p.type]; } }
    const lost = c => ['q', 'r', 'b', 'n', 'p'].map(t => { const n = Math.max(0, init[t] - cnt[c][t]); return n ? L[t] + '×' + n : ''; }).filter(Boolean).join(' ');
    return { w: lost('b'), b: lost('w'), d: mat.w - mat.b };
  },
  bar(x, c) {
    const mine = x.color === 'w' ? c.w : c.b, adv = x.color === 'w' ? c.d : -c.d;
    return `<div class="cbar ${x.active ? 'on' : ''}"><span class="av2">${x.avatar}</span><div class="cb-i"><b>${esc(x.name)}</b><small>${x.sub || (x.color === 'w' ? 'Blancas' : 'Negras')}</small></div><span class="cap">${mine || '—'}${adv > 0 ? ' · +' + adv : ''}</span>${x.clock !== undefined ? `<span class="ck" id="${x.clockId}">${CUI.fmt(x.clock)}</span>` : ''}</div>`;
  },
  opts() {
    const three = this.state === '3d';
    return `${three ? `<select aria-label="Cámara" onchange="CHV.setView(this.value)"><option value="">Cámara…</option><option value="w">Vista blancas</option><option value="b">Vista negras</option><option value="top">Vista cenital</option></select><select aria-label="Calidad gráfica" onchange="CHV.setQuality(this.value)">${[['auto', 'Calidad: auto'], ['high', 'Calidad alta'], ['med', 'Calidad media'], ['low', 'Calidad baja']].map(([v, t]) => `<option value="${v}" ${(S.chq || 'auto') === v ? 'selected' : ''}>${t}</option>`).join('')}</select>` : ''}<button class="btn alt" onclick="CHV.fs()">${CHV.fsOn ? 'Salir de pantalla completa' : 'Pantalla completa'}</button><button class="btn alt" onclick="tgS();CHV.redraw&&CHV.redraw()">${S.snd ? '🔊 Sonido' : '🔇 Sin sonido'}</button>`;
  },
  setView(v) { if (v && this.B) { this.B.view(v); if (v !== 'top') this.viewKey = v; } },
  setQuality(q) { S.chq = q; save(); if (this.B) this.B.setQuality(q); },
  /* ---- Pantalla ---- */
  layout(o) {
    CHV.pending = o; const c = CHV.caps(o.g);
    const promo = CUI.promo ? `<div class="promo3"><b>Corona tu peón</b><div>${[['q', 'Dama'], ['r', 'Torre'], ['b', 'Alfil'], ['n', 'Caballo']].map(([t, n]) => `<button class="btn" onclick="CUI.pick('${t}')">${n}</button>`).join('')}</div></div>` : '';
    return `<div class="ch3 chroom"><header class="ch3-top"><button class="ch3-back" onclick="${o.back || "go('cat','m')"}">← Menú</button><h3>AJEDREZ</h3><span class="ch3-eng">${o.eng || ''}</span><button class="ch3-back" onclick="CHV.fs()" aria-pressed="${CHV.fsOn}">${CHV.fsOn ? 'Salir de pantalla completa' : 'Pantalla completa'}</button></header>
      <div class="ch3-main"><div class="ch3-left">${CHV.bar(o.top, c)}${CHV.state === '3d' ? `<div class="b3box"><div class="b3slot" id="b3slot"></div>${promo}</div>` : `<div class="b2d">${CUI.board({ g: o.g, flip: o.flip, last: o.last })}${promo}</div>`}${CHV.bar(o.bottom, c)}</div>
      <aside class="ch3-panel"><div class="cst ${o.over ? 'over' : ''}" aria-live="polite">${o.banner}</div>${CHV.state === '2d' ? `<p class="mu"><small>Tablero 2D. Motivo de que no cargue el 3D: ${esc(CHV.err || 'desconocido')}</small><br><a href="/diag3d.html" target="_blank" rel="noopener">Abrir diagnóstico del 3D</a></p>` : ''}${o.info || ''}<h4>Historial</h4><div class="mv" id="mvl">${CUI.moves(o.history.map(CHV.san))}</div></aside></div>
      <footer class="ch3-bar">${o.buttons}${CHV.opts()}</footer>${o.modal || ''}</div>`;
  },
  // Se llama justo después de insertar el HTML: coloca el tablero 3D y lo sincroniza con la partida
  post() {
    const o = CHV.pending; if (!o) return; CHV.pending = null; CUI.after();
    if (CHV.state !== '3d' || !CHV.B) return;
    const slot = $('#b3slot'); if (!slot) return;
    if (CHV.B.el.parentNode !== slot) slot.appendChild(CHV.B.el);
    CHV.B.resize();
    const key = o.flip ? 'b' : 'w'; if (CHV.viewKey !== key) { CHV.B.view(key, CHV.viewKey === null); CHV.viewKey = key; }
    CHV.B.sync(o.g, { animate: !!o.animate, last: o.last });
    CHV.B.setMarks({ sel: CUI.sel, targets: CUI.targets, last: o.last, check: o.g.inCheck() ? o.g.kingSquare(o.g.turn()) : null });
  },
  /* ---- Ventana de fin de partida ---- */
  summary(h, ms) {
    const n = x => h.filter(s => x.test(s)).length;
    return [['Duración', CUI.fmt(ms)], ['Jugadas', Math.ceil(h.length / 2)], ['Capturas', n(/x/)], ['Jaques', n(/[+#]/)], ['Enroques', n(/^O-O/)]];
  },
  modal(o) {
    if (CHV.modalClosed) return '';
    return `<div class="chm" role="dialog" aria-modal="true"><div class="chm-card ${o.tone ? 'tone-' + o.tone : ''}"><div class="chm-crest" aria-hidden="true"></div><h2>${o.title}</h2><p>${o.sub}</p><dl>${o.stats.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>${o.extra || ''}<div class="chm-b">${o.buttons}<button class="btn alt" onclick="CHV.closeModal()">Ver tablero</button></div></div></div>`;
  },
  closeModal() { CHV.modalClosed = true; if (CHV.redraw) CHV.redraw(); },
};

document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && CHV.fsOn) CHV.fsExit(); });
document.addEventListener('webkitfullscreenchange', () => { if (!document.webkitFullscreenElement && CHV.fsOn) CHV.fsExit(); });
