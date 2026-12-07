/*
 * MOZO STORE – intro "WHEN THE TIME IS RIGHT"
 * Przelot kamery przez mgłę i korytarz świateł (WebGL, bez bibliotek),
 * logo MN wyłania się ze światła, ENTER przelatuje "przez" logo do sklepu.
 * Fallbacki: brak WebGL -> animacja CSS; prefers-reduced-motion -> statyczna plansza;
 * opcjonalne wideo z ustawień sekcji zastępuje scenę WebGL.
 */
(function () {
  'use strict';

  var html = document.documentElement;
  var root = document.getElementById('MozoIntro');
  if (!root) return;
  if (!html.classList.contains('intro-active')) { root.remove(); return; }

  var STORAGE_KEY = 'mozo-intro-seen';
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var canvas = root.querySelector('.mozo-intro__gl');
  var video = root.querySelector('.mozo-intro__video');
  var enterBtn = root.querySelector('[data-intro-enter]');
  var skipBtn = root.querySelector('[data-intro-skip]');
  var timers = [];
  var leaving = false;
  var raf = 0;

  function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
  function smooth(a, b, x) { var t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

  // ---- sekwencja DOM (logo, napis, przycisk) --------------------------------
  function runSequence(fast) {
    var k = fast ? 0.25 : 1;
    later(function () { root.classList.add('is-logo'); }, 2300 * k);
    later(function () { root.classList.add('is-copy'); }, 3300 * k);
    later(function () {
      root.classList.add('is-ready');
      if (enterBtn) enterBtn.focus({ preventScroll: true });
    }, 4200 * k);
  }

  // ---- wyjście z intro ---------------------------------------------------
  var leaveStart = 0;
  function enter(instant) {
    if (leaving) return;
    leaving = true;
    leaveStart = performance.now();
    try { sessionStorage.setItem(STORAGE_KEY, '1'); } catch (e) {}
    root.classList.add('is-leaving');
    var duration = instant || reduceMotion ? 350 : 1250;
    if (instant) root.classList.add('is-instant');
    later(finish, duration);
  }

  function finish() {
    timers.forEach(clearTimeout);
    cancelAnimationFrame(raf);
    html.classList.remove('intro-active');
    html.classList.add('intro-done');
    if (video) { try { video.pause(); } catch (e) {} }
    root.remove();
    document.dispatchEvent(new CustomEvent('mozo:intro-finished'));
  }

  if (enterBtn) enterBtn.addEventListener('click', function () { enter(false); });
  if (skipBtn) skipBtn.addEventListener('click', function () { enter(true); });
  root.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') enter(true);
  });

  // ---- tryb ograniczonego ruchu -----------------------------------------
  if (reduceMotion) {
    root.classList.add('is-static', 'is-logo', 'is-copy', 'is-ready');
    if (enterBtn) enterBtn.focus({ preventScroll: true });
    return;
  }

  // ---- wideo zamiast WebGL (np. render 3D z Blendera) -------------------
  if (video) {
    root.classList.add('has-video');
    var p = video.play();
    if (p && p.catch) p.catch(function () {});
    runSequence(false);
    return;
  }

  // ---- WebGL ---------------------------------------------------------------
  var gl = canvas && (canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' }) ||
                      canvas.getContext('experimental-webgl'));
  if (!gl) {
    root.classList.add('no-gl');
    runSequence(false);
    return;
  }

  var VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  var FRAG = [
    'precision mediump float;',
    'uniform vec2 uRes;uniform float uTime,uTravel,uOpen,uReveal,uFlash,uLeave;',
    'float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}',
    'float noise(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);',
    ' return mix(mix(hash(i),hash(i+vec2(1.,0.)),u.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),u.x),u.y);}',
    'float fbm(vec2 p){float v=0.,a=.5;mat2 m=mat2(1.6,1.2,-1.2,1.6);',
    ' for(int i=0;i<5;i++){v+=a*noise(p);p=m*p;a*=.5;}return v;}',
    'void main(){',
    ' vec2 uv=(gl_FragCoord.xy-.5*uRes)/uRes.y;',
    ' uv*=1.0-uLeave*0.35;',
    ' float d=length(uv);',
    ' vec3 col=vec3(.03,.032,.04)*(1.-d*.4);',
    // korytarz: pionowe słupy świateł i niebieskie barierki pędzące obok kamery
    ' float ax=abs(uv.x)+.001;float wz=.38/ax;',
    ' float wall=step(abs(uv.y),ax*.62)*smoothstep(.06,.42,ax);',
    ' float bars=smoothstep(.93,1.,fract(wz*.55+uTravel*.9));',
    ' float rail=exp(-abs(abs(uv.y+ax*.05)-ax*.34)*160.)*smoothstep(.04,.5,ax);',
    ' float corridor=(1.-uOpen*.75);',
    ' col+=bars*wall*exp(-wz*.12)*vec3(.82,.86,1.)*.55*corridor;',
    ' col+=rail*vec3(.32,.48,1.)*.75*corridor;',
    // światło w centrum + promienie
    ' float ang=atan(uv.y,uv.x);',
    ' float rays=fbm(vec2(ang*4.,uTime*.15))*fbm(vec2(ang*9.+3.,-uTime*.1));',
    ' float core=.05/(d*d*6.+.04);',
    ' col+=vec3(.86,.89,.96)*(core*.55*uReveal+pow(rays,2.)*1.5*exp(-d*2.2)*uReveal);',
    // warstwy chmur nadlatujące na kamerę
    ' for(int i=0;i<6;i++){',
    '  float fi=float(i);',
    '  float z=fract(fi/6.+uTravel*.22);',
    '  float sc=mix(5.,.35,z*z);',
    '  vec2 p=uv*sc+vec2(fi*17.3,fi*9.1)+vec2(uTime*.03,0.);',
    '  float n=fbm(p);',
    '  float fade=smoothstep(0.,.35,z)*(1.-smoothstep(.78,1.,z));',
    '  float hole=smoothstep(.05,.22+.9*z,d);',
    '  float dens=smoothstep(.42,.9,n)*fade*mix(1.,hole,uOpen);',
    '  float lit=.22+.9*exp(-d*1.8)*(.35+uReveal);',
    '  col=mix(col,vec3(.78,.8,.86)*n*lit,dens*.7);',
    ' }',
    ' col=mix(col,vec3(.96,.95,.93),uFlash);',
    ' col*=1.-.55*smoothstep(.4,1.3,d)*(1.-uFlash);',
    ' col+=(hash(gl_FragCoord.xy+fract(uTime)*100.)-.5)*.035;',
    ' gl_FragColor=vec4(col,1.);',
    '}'
  ].join('\n');

  function shader(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  var prog;
  try {
    prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  } catch (err) {
    if (window.console) console.warn('[MOZO intro] WebGL fallback:', err);
    root.classList.add('no-gl');
    runSequence(false);
    return;
  }

  gl.useProgram(prog);
  var buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  var loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  var U = {};
  ['uRes', 'uTime', 'uTravel', 'uOpen', 'uReveal', 'uFlash', 'uLeave'].forEach(function (n) { U[n] = gl.getUniformLocation(prog, n); });

  // Mgła jest miękka, więc renderujemy w niższej rozdzielczości (szybciej na telefonach).
  var quality = Math.min(window.devicePixelRatio || 1, 1.5) * (window.innerWidth < 768 ? 0.5 : 0.6);
  function resize() {
    var w = Math.max(1, Math.round(window.innerWidth * quality));
    var h = Math.max(1, Math.round(window.innerHeight * quality));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w; canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
  }
  resize();
  window.addEventListener('resize', resize);

  var start = performance.now();
  var last = start;
  var travel = 0;

  function frame(now) {
    var t = (now - start) / 1000;
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    var speed = 0.16 + 1.7 * Math.exp(-t * 0.85);
    var lt = leaving ? (now - leaveStart) / 1000 : 0;
    var leave = leaving ? smooth(0, 1.1, lt) : 0;
    if (leaving) speed += leave * 7.5;
    travel += speed * dt;

    gl.uniform2f(U.uRes, canvas.width, canvas.height);
    gl.uniform1f(U.uTime, t);
    gl.uniform1f(U.uTravel, travel);
    gl.uniform1f(U.uOpen, smooth(2.0, 4.4, t));
    gl.uniform1f(U.uReveal, smooth(1.4, 4.0, t));
    gl.uniform1f(U.uFlash, leaving ? smooth(0.35, 0.95, lt) : 0);
    gl.uniform1f(U.uLeave, leave);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  runSequence(false);
})();
