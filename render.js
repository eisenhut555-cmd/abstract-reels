// WebGL2-Renderer: „gemalte 2.5D“-Optik nach der Referenz.
// Ablauf pro Bild: Szene (Hintergrund + Körper + Partikel) -> Glühen (Bloom) -> Endbild (Korn, Vignette)
const VS = `#version 300 es
in vec2 p; out vec2 vUv;
void main(){ vUv = p * 0.5 + 0.5; gl_Position = vec4(p, 0., 1.); }`;

const STROKES = `
// --- Gemalte Pinselspuren in Schichten -------------------------------------------------------------
// Jede Schicht: ein gedrehtes Raster, pro Zelle eine Pinselspur mit eigener Art, Größe, Neigung und Farbe.
// Arten (Anteil über „Pinsel-Vielfalt“ uBVar):  Strich (Standard) · Tupfer (kurz, breit) · Fläche/Feld (groß, unregelmäßig)
//                                               · Trockenpinsel (Strich mit Lücken – die Farbe darunter scheint durch)
// Spuren überlappen; wo mehrere liegen, gewinnt die „zuletzt gemalte“ (zufällige Reihenfolge). Lücken zeigen die Schicht darunter.
// Rückgabe: x,y,z = Zufallswerte der sichtbaren Spur (Helligkeit, Farbton, Sättigung), w = Kante (0 innen .. 1 Rand)
vec4 strokeLayer(vec2 p, vec2 dir, float scale, float seed, float presence, float det, float fieldLayer, out vec2 loc){
  float ga = (hash(vec2(seed, 3.)) - .5) * .24; mat2 G = mat2(cos(ga), sin(ga), -sin(ga), cos(ga));
  vec2 q = G * p * scale; q.y *= .5;
  q.y += hash(vec2(floor(q.x), seed)) * 3.;                         // Spalten versetzt -> kein Raster
  vec2 i = floor(q), f = fract(q);
  // Referenz: Striche laufen steil (fast senkrecht) – halb Formrichtung, halb Senkrechte
  vec2 dv = dir * (dir.y < 0. ? -1. : 1.);
  vec2 dl = G * normalize(mix(dv, vec2(0., 1.), .5));
  float pPatch = fieldLayer > .5 ? 1. : .03 + .22 * uBVar, pDab = .04 + .28 * uBVar, pDry = .02 + .18 * uBVar;
  float best = -1.; vec4 res = vec4(-1.); loc = vec2(0.);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), id = i + g + seed;
    float h1 = hash(id), h2 = hash(id + 7.31), h3 = hash(id + 13.17), h4 = hash(id + 21.73), h5 = hash(id + 41.3);
    float h6 = hash(id + 57.1), h7 = hash(id + 63.7);
    if (h4 > presence) continue;                                   // Lücke -> untere Schicht bleibt sichtbar
    vec2 c = f - (g + vec2(h1, h2) * 1.1 - .05);                   // Mitte frei in der Zelle (auch darüber hinaus)
    c.y *= 2.;                                                     // zurück in gleichmäßige Einheiten
    // Art der Spur und eigene Größe (Vielfalt -> stärkere Größenunterschiede)
    float isPatch = step(h6, pPatch), isDab = (1. - isPatch) * step(h6, pPatch + pDab), isDry = (1. - isPatch) * (1. - isDab) * step(h6, pPatch + pDab + pDry);
    float sc = mix(1., mix(.45, 1.55, h7), uBVar);
    float ang = atan(dl.y, dl.x) + (h3 - .5) * (.2 + isPatch * 1.2 + isDab * .6) + (h5 - .5) * .08, ca = cos(ang), sa = sin(ang);
    vec2 l = vec2(ca * c.x + sa * c.y, -sa * c.x + ca * c.y);
    float L = mix(.75, 1.75, h2), W = mix(.24, .62, h1 * h1) * mix(.85, 1.15, h5);   // flacher Borstenpinsel
    if (isDab > .5)   { L = mix(.3, .6, h2); W = mix(.3, .55, h1); }                  // Tupfer: kurz und breit
    if (isPatch > .5) { L = mix(.75, 1.25, h2); W = mix(.6, 1.05, h1); }              // Fläche/Feld: groß, fast quadratisch
    L *= sc; W *= sc;
    float u = l.x / L, edge;
    if (isPatch > .5) {
      // Feld: unregelmäßiger, verwischter Umriss (niederfrequent verbogen), Rand nicht blockig
      vec2 lw = l + (vec2(noise(l * 2.2 + id), noise(l * 2.2 + id + 9.1)) - .5) * .45 * W;
      edge = pow(pow(abs(lw.x / L), 3.) + pow(abs(lw.y / W), 3.), 1. / 3.) + (noise(l * 6. + id * 1.7) - .5) * .12 * det;
    } else {
      float taper = 1. - smoothstep(.4, 1., u) * (.12 + isDab * .3);
      float rough = (noise(vec2(l.x * 4.5 + id.x * 3.1, id.y * 5.7)) - .5) * (.12 + isDab * .15) * det;
      float ev = max(0., abs(l.y) / (W * taper) + rough);
      float eu = abs(u) + (noise(vec2(l.y * 7. + id.y, id.x)) - .5) * .3 * det * smoothstep(.3, 1., abs(u));
      float ex = isDab > .5 ? 2.6 : 7.;                              // Tupfer rund, Strich blockig
      edge = pow(pow(max(eu, 0.), ex) + pow(ev, ex), 1. / ex);
      // Trockenpinsel: Lücken in Zugrichtung – dort scheint die Farbe darunter durch
      if (isDry > .5 && noise(vec2(l.x * 2.5 / L, l.y / W * 3.5) + id * 3.3) > .56 + .25 * (1. - abs(u))) edge = 2.;
    }
    if (edge < 1. && h4 * 3.1 + h1 > best) {
      best = h4 * 3.1 + h1; res = vec4(h1, h3, hash(id + 31.9), edge);
      loc = isPatch > .5 ? l * .12 : vec2(l.x, l.y / W);           // Felder: fast keine Borsten
    }
  }
  return res;
}
vec4 paintStrokes(vec2 p, vec2 dir, float sz, float det, out vec2 loc, out float layerK){
  vec4 top = vec4(.5, .5, .5, 1.); loc = vec2(0.); layerK = 1.;   // w = 1: hier liegt keine Spur (kein Glanz in Lücken)
  vec2 lc;
  // unterste Schicht: große Farbfelder; darüber Striche grob -> fein. Mehr Vielfalt = mehr Lücken, durch die Felder sichtbar werden
  highp float scales[5]; scales[0] = .45; scales[1] = 1.; scales[2] = 1.7; scales[3] = 2.8; scales[4] = 4.6;
  highp float pres[5]; pres[0] = .55 + .4 * uBVar; pres[1] = mix(.98, .6, uBVar); pres[2] = .75; pres[3] = .55; pres[4] = .38;
  for (int k = 0; k < 5; k++) {
    float ra = (float(k) - 2.) * .22;                               // jede Schicht etwas anders geneigt
    vec2 dk = vec2(dir.x * cos(ra) - dir.y * sin(ra), dir.x * sin(ra) + dir.y * cos(ra));
    vec4 r = strokeLayer(p + vec2(float(k) * 3.7, float(k) * 1.3), dk, sz * scales[k], float(k) * 17.3, pres[k], det, k == 0 ? 1. : 0., lc);
    if (r.x >= 0.) { top = r; loc = lc; layerK = scales[k]; }
  }
  return top;
}
`;

const COMMON = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv; out vec4 o;
const float TAU = 6.2831853;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
// ungültige Werte (NaN/Unendlich) abfangen – sonst verschmiert die Unschärfe sie zu dunklen Flecken
vec4 fin(vec4 c){ bvec4 bad = bvec4(isnan(c.x) || isinf(c.x), isnan(c.y) || isinf(c.y), isnan(c.z) || isinf(c.z), isnan(c.w) || isinf(c.w));
  return any(bad) ? vec4(0.) : clamp(c, -64., 64.); }
`;

const FS_SCENE = COMMON + `
uniform sampler2D uShape, uFlow, uCol, uObj;
uniform vec2 uRes; uniform float uPhase;
uniform vec3 uRampA[5], uRampB[5], uRim, uBg1, uBg2, uSmudge;
uniform float uFlowAmt, uFlowScale, uPulse, uStroke, uChaos, uBands, uLightAng, uLightWander, uPlastic, uGloss, uRimAmt, uParticles, uGlowBg;
uniform float uLines, uDyn, uLayer, uTSeed, uTVar; uniform vec3 uBase; uniform vec4 uVq;
uniform float uSat, uBreath, uFloat, uSpin, uGlowPulse, uBgStrokes, uEdge, uAccent;

vec2 loopc(float r, float off){ float a = (uPhase + off) * TAU; return r * vec2(cos(a), sin(a)); }
// Pinseltupfer: Voronoi-Zellen, jede Zelle ein flacher Farbklecks
vec3 dabs(vec2 p){ vec2 i = floor(p), f = fract(p); float md = 9., md2 = 9.; vec2 id = vec2(0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), r = g + vec2(hash(i + g), hash(i + g + 19.1)) - f; float d = dot(r, r);
    if (d < md) { md2 = md; md = d; id = i + g; } else if (d < md2) md2 = d; }
  return vec3(hash(id + 3.7), hash(id + 8.1), sqrt(md2) - sqrt(md)); }
vec3 rgb2hsl(vec3 c){ c = clamp(c, 0., 1.); float mx = max(max(c.r, c.g), c.b), mn = min(min(c.r, c.g), c.b), l = (mx + mn) * .5, h = 0., s = 0.;
  if (mx > mn) { float d = mx - mn; s = l > .5 ? d / max(2. - mx - mn, 1e-4) : d / max(mx + mn, 1e-4);
    if (mx == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6. : 0.); else if (mx == c.g) h = (c.b - c.r) / d + 2.; else h = (c.r - c.g) / d + 4.; h /= 6.; }
  return vec3(h, s, l); }
vec3 hsl2rgb(vec3 x){ vec3 k = clamp(abs(mod(x.x * 6. + vec3(0., 4., 2.), 6.) - 3.) - 1., 0., 1.);
  return x.z + x.y * (k - .5) * (1. - abs(2. * x.z - 1.)); }
// Farbleiter aus einer beliebigen Farbe (gleiche Logik wie die Farbwelten: tiefer Schatten -> sattes Mittel -> helles Licht)
vec3 rampCol(vec3 col, float t){
  // gleiche Leiter wie die Farbwelten (Referenz-Messung): Schatten warm & satt, Mitte erdig, Lichter zum Backlight gedreht
  vec3 h = rgb2hsl(col); vec3 hr = rgb2hsl(uRim);
  float dir = mod(hr.x - h.x + 1.5, 1.) - .5 >= 0. ? 1. : -1.;
  bool grey = h.y < .15;
  float s = grey ? h.y : min(h.y, .62), lk = .6 + .4 * min(1.8, h.z / .36);
  highp float L[5]; L[0] = .11; L[1] = .22; L[2] = .34; L[3] = .5; L[4] = .7;
  highp float S[5]; S[0] = 1.2; S[1] = .8; S[2] = 1.05; S[3] = 1.35; S[4] = 1.35;
  highp float H[5]; H[0] = -6.; H[1] = -4.; H[2] = -1.; H[3] = 0.; H[4] = 14.;
  highp vec3 c[5];
  for (int i = 0; i < 5; i++) c[i] = hsl2rgb(vec3(h.x + (grey ? 0. : dir * H[i] / 360.), min(.9, s * (grey ? 1. : S[i])), min(.8, L[i] * lk)));
  t = clamp(t, 0., 1.) * 4.;
  return t < 1. ? mix(c[0], c[1], t) : t < 2. ? mix(c[1], c[2], t - 1.) : t < 3. ? mix(c[2], c[3], t - 2.) : mix(c[3], c[4], t - 3.); }
// Farbleitern aus dem Referenzbild (Anker = matter Rotwein #7e2935: 352°, S .51, L .33).
// Jede Zeile: Farbton-Versatz in Grad, Sättigung, Helligkeit. Ändert sich der Anker, wandert alles mit.
vec3 schemeCol(vec3 a, float v, float cool, float r1, float r2){
  vec3 ah = rgb2hsl(a);
  float ks = clamp(ah.y / .51, .3, 1.8), lk = clamp(sqrt(max(ah.z, .05) / .33), .6, 1.6);
  highp vec3 W[5]; W[0] = vec3(3., .73, .20); W[1] = vec3(0., .51, .31); W[2] = vec3(-3., .60, .41); W[3] = vec3(0., .77, .58); W[4] = vec3(-13., .59, .72);
  highp vec3 C[5]; C[0] = vec3(-9., .55, .15); C[1] = vec3(-14., .44, .26); C[2] = vec3(-11., .39, .38); C[3] = vec3(-21., .54, .53); C[4] = vec3(-17., .50, .64);
  float t = clamp(v, 0., 1.) * 4.; int k = int(min(floor(t), 3.)); float f = t - float(k);
  vec3 e = mix(mix(W[k], W[k + 1], f), mix(C[k], C[k + 1], f), cool);
  float dh = e.x + ((r1 - .5) * 14. + (r2 - .5) * 6.) * uDyn;          // jeder Strich mit eigenem Farbton
  return hsl2rgb(vec3(fract(ah.x + dh / 360. + 1.), clamp(e.y * ks * (1. + (r2 - .5) * .3 * uDyn), 0., 1.), clamp(e.z * lk, 0., .92)));
}
vec3 ramp(highp vec3 c[5], float t){
  t = clamp(t, 0., 1.) * 4.; int k = int(min(floor(t), 3.)); float f = t - float(k);
  vec3 a = c[0], b = c[1];
  if (k == 1) { a = c[1]; b = c[2]; } else if (k == 2) { a = c[2]; b = c[3]; } else if (k == 3) { a = c[3]; b = c[4]; }
  return mix(a, b, f); }

// Fluss: geschlossene Schleife durch Rauschen, das auf einem Kreis „wandert“ -> nahtloser Loop; dazu Atmen und Schweben
vec2 flowUv(vec2 uv){
  vec2 asp = vec2(uRes.x / uRes.y, 1.), P = uv * asp;
  float pulse = sin(uPhase * TAU);
  vec2 q = P * uFlowScale;
  vec2 w = vec2(fbm(q + loopc(.9, 0.)), fbm(q + vec2(5.2, 1.3) + loopc(.9, .25))) - .5;
  w += .5 * (vec2(fbm(q * 2.1 + w * 1.5 + loopc(.6, .5) + 9.), fbm(q * 2.1 + w * 1.5 + loopc(.6, .75) + 3.)) - .5);
  // Objekt und Textur fließen nicht mehr (Schweben/Atmen bewegen das 3D-Objekt selbst)
  return uv;
}
// Objektkoordinaten (16 Bit in 2×8 Bit gepackt) -> Ruhelage des Objekts
vec2 unpackObj(vec4 OB){ return (vec2(OB.r + OB.g / 255., OB.b + OB.a / 255.) - .5) * 2.; }
// Glanz entsteht nur über Pinselstriche: ein Strich ist ganz Glanz oder gar nicht (keine runden Spiegelpunkte)
float strokeHighlight(vec3 N, vec3 L, vec4 PS, float gloss, float extra){
  vec3 Hh = normalize(L + vec3(0., 0., 1.));
  // sehr breite, flache Glanzzone: ändert sich innerhalb eines Strichs kaum -> Strich ist ganz Glanz oder gar nicht (keine runde Kante)
  float spB = max(dot(N, Hh), 0.);
  float raw = spB * .5 + (PS.y - .5) * 1.5 + (PS.z - .5) * .3 + extra;
  return step(1.02 - gloss * .2, raw) * step(PS.w, .995);
}
void main(){
  vec2 asp = vec2(uRes.x / uRes.y, 1.);
  vec2 P = vUv * asp;
  float pulse = sin(uPhase * TAU);
  vec2 suv = flowUv(vUv);
  // ausgefranste, gemalte Silhouette: Abtastung leicht vom Pinseltupfer verschoben
  // (stetiges Rauschen statt Zellen -> keine harten, abgeschnittenen Kanten)
  vec2 jit = vec2(0.);   // keine Bildschirm-Unruhe mehr (sie ließ Striche an den Kanten springen)
  vec4 S = texture(uShape, suv + jit), F = texture(uFlow, suv + jit);
  vec2 px = 1.0 / uRes;
  float cov = (S.a + texture(uShape, suv + jit + vec2(px.x, 0)).a + texture(uShape, suv + jit - vec2(px.x, 0)).a
             + texture(uShape, suv + jit + vec2(0, px.y)).a + texture(uShape, suv + jit - vec2(0, px.y)).a) / 5.;
  // weicher Schein der Formen auf dem Hintergrund (statt vorberechneter Maske)
  float halo = 0.;
  for (int k = 0; k < 8; k++) { float a = float(k) * .785398; vec2 o = vec2(cos(a), sin(a));
    halo += texture(uShape, suv + o * .035 / asp).a + texture(uShape, suv + o * .08 / asp).a * .7; }
  halo /= 13.6;

  // --- Hintergrund: warmes Anthrazit, fleckig wie grundierte Leinwand, graue Pinselwolken
  float m1 = fbm(P * 2.2 + 3.), m2 = fbm(P * 6. + 11.);
  vec3 col = mix(uBg1, uBg2, smoothstep(.3, .75, m1));
  col = mix(col, uSmudge, smoothstep(.6, .8, fbm(P * 1.3 + vec2(7., 2.))) * .3);
  col *= .92 + .16 * m2;
  // farbiger Schein der Formen auf dem Hintergrund
  col += uRampA[2] * halo * uGlowBg * 1.4 * .85;          // kein eigenes Pulsieren der Umgebung

  // --- Körper
  // nur wo wirklich Geometrie in der Nähe ist (sonst erzeugt das Rauschen weit weg vom Objekt Phantom-Pünktchen)
  float a = smoothstep(.12, .88, cov + (noise(P * 26.) - .5) * .18 * uChaos) * step(.01, cov);
  vec3 bodyCol = vec3(0.); float strokeF = 1.;
  if (a > .001) {
    // Rand: liegt dieser Pixel im 3D-Puffer schon im Hintergrund, Werte vom nächsten Objektpixel nehmen
    vec2 ouv = suv;
    if (S.a < .5) {
      for (int k = 0; k < 8; k++) { float an = float(k) * .785398; vec2 cand = suv + vec2(cos(an), sin(an)) * px * 1.5;
        if (texture(uShape, cand).a > .5) { ouv = cand; break; } }
      S = texture(uShape, ouv); F = texture(uFlow, ouv);
    }
    vec2 nxy = S.rg * 2. - 1.;
    vec3 N = normalize(vec3(nxy, sqrt(max(0., 1. - dot(nxy, nxy)))));
    float la = uLightAng + uLightWander * .35 * sin(uPhase * TAU) + uSpin * uPhase * TAU;
    vec3 L = normalize(vec3(cos(la), sin(la), .6));              // Hauptlicht von schräg oben
    vec3 R = normalize(vec3(-cos(la), -sin(la) * .4 + .2, .25)); // Kantenlicht von hinten (kühl)
    // Pinselstrich dieses Pixels kommt fertig aus dem 3D-Durchgang (dort exakt auf der Oberfläche berechnet)
    vec4 PS = texture(uObj, ouv);
    vec3 d1 = vec3(PS.x, PS.y, PS.w), d2 = vec3(PS.z, fract(PS.x * 7.13 + PS.y), PS.w), d3 = vec3(fract(PS.y * 5.7 + PS.z), PS.z, PS.w);
    // Farbe trägt sich am Strichrand etwas dicker auf (leichte Kante), innen ruhig
    float ridge = smoothstep(.7, .97, PS.w);
    float strokeN = (PS.x - .5) * .6 + ridge * .1 * (PS.y - .5);
    float bristle = (F.r - .5) * 2.;                             // Borsten (aus dem 3D-Durchgang)
    float ndl = max(dot(N, L), 0.);
    float occl = smoothstep(0., .35, S.b);                       // Kanten etwas dunkler
    // überwiegend sattes Mittel, Schatten auf der lichtabgewandten Seite, kleine helle Zonen
    // Licht „umwickelt“ den Körper wie in der Referenz: auch die Schattenseite bleibt Rotwein, nicht Schwarz
    float ndlw = clamp((dot(N, L) + .4) / 1.4, 0., 1.);
    float v = .1 + ndlw * .8 * mix(.75, 1., occl);   // das hellste Rosa bleibt kleinen Stellen vorbehalten
    v = pow(v, 1.8) + strokeN * .5 * uChaos + (F.g - .5) * .2 * min(uChaos, 1.6);   // + gemalte Unregelmäßigkeit der Lichtgrenze
    // Farbstufen statt Verlauf – Kanten der Stufen weich wie Pinsel
    // Helligkeits-Verteilung wie im Referenzbild: viel Rotwein und Mitteltöne, wenig Licht, kaum Rosa
    // (Anteile je Stufe dunkel -> hell: 24 %, 32 %, 26 %, 12 %, 2 %)
    v = clamp(v, 0., 1.);
    v = v < uVq.x ? v / uVq.x * .2 : v < uVq.y ? .2 + (v - uVq.x) / (uVq.y - uVq.x) * .2 : v < uVq.z ? .4 + (v - uVq.y) / (uVq.z - uVq.y) * .2
      : v < uVq.w ? .6 + (v - uVq.z) / (uVq.w - uVq.z) * .2 : .8 + (v - uVq.w) / (1. - uVq.w) * .2;
    float bands = max(2., uBands);
    float vb = floor(v * bands) / (bands - 1.);
    float fr = fract(v * bands);
    vb += smoothstep(.82, 1., fr) / (bands - 1.);
    // helle Stufen nur strichweise: ein Teil der Striche im Licht bleibt eine Stufe dunkler -> Lichtzone folgt den Strichen, keine runde Kontur
    float stepDn = 1. / (bands - 1.);
    if (vb > .95) vb -= step(PS.z, .8) * stepDn;                 // hellste Stufe: nur einzelne Striche
    else if (vb > .7) vb -= step(PS.z, .42) * stepDn;
    else if (vb > .45) vb -= step(PS.z, .25) * stepDn;
    // Akzent + Material aus dem 3D-Durchgang
    float kb = floor(F.b * 15. + .5), accF = mod(kb, 2.), matF = floor(kb * .5 + .01);
    float isMetal = step(.5, matF) * step(matF, 1.5), isMatt = step(1.5, matF) * step(matF, 2.5), isGlow = step(2.5, matF) * step(matF, 3.5);
    if (isMatt > .5) { vb = floor(mix(vb, .42, .4) * 4. + .5) / 4.; }                         // Ton/Matt: wenig Kontrast
    if (isMetal > .5) {                                                                        // Metall: gemalte Spiegelung
      vec3 rfl = reflect(vec3(0., 0., -1.), N);
      float envT = clamp(.5 + .55 * rfl.y + .2 * rfl.x + strokeN * .7 * uChaos, 0., 1.);
      vb = floor(pow(envT, 1.3) * 4. + .5) / 4.;
    }
    vec4 IC = texture(uCol, ouv);
    bool imgGrey = IC.a > .5 && rgb2hsl(IC.rgb).y < .15;
    float rimK = IC.a > .5 ? .5 : 1.;
    // --- Farblogik aus dem Referenzbild (fest): zwei Farbleitern um einen Anker
    //  warm = Seite des Hauptlichts (Rotwein -> sattes Rot -> Koralle -> Rosa)
    //  kühl = Seite des Backlights (Pflaume -> Burgund-Violett -> Mauve -> Fuchsia)
    //  Übergang nicht weich, sondern pro Pinselstrich entschieden – wie gemalt
    float side = smoothstep(.15, .85, dot(N, normalize(vec3(R.xy, .35))));   // nur die dem Backlight zugewandte Seite (Mitte bleibt warm)
    // pro Strich: warm ODER kühl (keine Mischfarben). „Backlight“-Regler verschiebt die Grenze.
    // kühl nur zum Rand hin (Referenz: Kernschatten in der Mitte bleibt tiefroter Rotwein)
    float edgeK = smoothstep(.08, .55, 1. - max(N.z, 0.));
    float coolRaw = side * edgeK * (1. - smoothstep(.5, 1.05, ndlw)) * .95 - .12 + (d2.x - .5) * .8 * uDyn + (uRimAmt - 1.1) * .25;
    float coolW = smoothstep(.46, .54, coolRaw) * rimK;
    float vj = clamp(vb + (d1.x - .5) * .08 * uDyn, 0., 1.);
    // graue/schwarze Teile (z. B. Masken): nicht flach grau, sondern in den dunklen Tönen der Farbwelt gemalt –
    // gleiche Pinselstriche und Lichtstufen, Helligkeit folgt der Originalfarbe
    float icL = dot(IC.rgb, vec3(.3, .59, .11));
    vec3 greyCol = schemeCol(uBase, clamp(vj * (.3 + icL * 1.2) + (d1.x - .5) * .1, 0., 1.), coolW, d1.y, d3.y);
    greyCol = mix(vec3(dot(greyCol, vec3(.3, .59, .11))), greyCol, .55 - icL * .3);
    vec3 base = imgGrey ? greyCol : schemeCol(IC.a > .5 ? IC.rgb : uBase, vj, coolW, d1.y, d3.y);
    if (accF > .5) base = ramp(uRampB, vb);                      // Stiele/Blätter: Akzent
    if (isMetal > .5) { float lm = dot(base, vec3(.3, .59, .11)); base = mix(vec3(lm), base, .5) * mix(.45, 1.6, vb * vb); }   // Chrom: entsättigt, harter Kontrast
    if (isMatt > .5) { float lm = dot(base, vec3(.3, .59, .11)); base = mix(vec3(lm), base, .72); }
    if (isGlow > .5) base = schemeCol(IC.a > .5 ? IC.rgb : uBase, .78 + (d1.x - .5) * .3, 0., d1.y, d3.y) * 1.25;
    vec3 accCol = ramp(uRampB, clamp(vb * .75 + .1, 0., 1.));
    float bounce = smoothstep(.05, .75, -N.y) * (1. - smoothstep(.2, .7, ndl)) * (1. - accF) * (1. - isGlow);
    base = mix(base, base * .55 + accCol * .55, bounce * uAccent * .6 * rimK);
    float accentGlow = 0.;
    // Backlight-Treffer: mattes Violett (fast Blau) in einzelnen Strichen am Rand der kühlen Seite
    float rimHit = side * smoothstep(.28, .7, 1. - max(N.z, 0.)) * step(.55, d3.x) * min(1., uRimAmt) * rimK * (1. - accF) * (1. - isGlow);
    base = mix(base, uRim, rimHit * .85);
    base *= 1. + bristle * .22 * uChaos;
    // kräftigere Farben: Sättigung anheben
    float lum = dot(base, vec3(.299, .587, .114));
    base = max(mix(vec3(lum), base, uSat), 0.);
    // Schattenseite kippt ins Kühle (blau-violett), wie in der Referenz
    // Referenz: die Schatten bleiben warmes Weinrot – kühl wird es nur dort, wo das Backlight streift (siehe unten)

    // kühles Reflexlicht von hinten + Glanzkante
    float fres = pow(1. - max(N.z, 0.), 2.2);   // Referenz: Blue light nur als schmales Band (~3 % der Fläche)
    float rimL = max(dot(N, R), 0.) * .8 + .2;
    float rim = fres * rimL;
    float glowP = 1. + uGlowPulse * .5 * (.5 + .5 * sin(uPhase * TAU * 2.));
    // Backlight färbt nur den Rand auf seiner eigenen Seite (Referenz: Schatten bleiben Rotwein)
    base = mix(base, uRim * 1.05 + base * .2, smoothstep(.45, .85, rim + (d1.y - .5) * .25) * side * min(.3 * uRimAmt, .85) * rimK);
    // hellster Saum direkt an der Kante
    base += uRim * smoothstep(.6, .98, rim) * .14 * uRimAmt * glowP;
    // Glanz: nur ganze Pinselstriche im Lichtbereich werden hell (kein runder Spiegelpunkt)
    float hl = strokeHighlight(N, L, PS, uGloss * (1. - isMatt) + isMetal * .6, isMetal * .25) * (1. - isGlow);
    // Glanzfarbe wie in der Referenz: leuchtendes Korallrot bis Rosa (nicht Weiß); Metall heller
    vec3 hlCol = mix(schemeCol(IC.a > .5 && !imgGrey ? IC.rgb : uBase, .8 + PS.x * .2, coolW * .5, d1.y, d3.y), vec3(1.), .06 + isMetal * .4);
    if (imgGrey) {                                                // dunkle/graue Teile: gedämpfter Glanz statt heller Rosa-Fläche
      hlCol = schemeCol(uBase, clamp(.45 + icL * .45 + PS.x * .12, 0., 1.), coolW * .5, d1.y, d3.y);
      hlCol = mix(vec3(dot(hlCol, vec3(.3, .59, .11))), hlCol, .6); hl *= .75; }
    if (accF > .5) hlCol = mix(ramp(uRampB, 1.), vec3(1.), .2);
    base = mix(base, hlCol, hl * .92);
    // Leuchtende Schnittkanten (Emission) – wird vom Bloom aufgegriffen
    vec3 emis = (uRim * pow(rim, 2.6) * 1.3 * uRimAmt * (1. - isMatt) * (.3 + .7 * side) + hlCol * hl * .12 * uGloss) * glowP + base * isGlow * .55;
    // ganz schmale Highlightkante direkt an der Silhouette – immer da, unabhängig von der Lichtrichtung
    float inner = (texture(uShape, suv + jit + vec2(px.x * 1.6, 0)).a * texture(uShape, suv + jit - vec2(px.x * 1.6, 0)).a
                 * texture(uShape, suv + jit + vec2(0, px.y * 1.6)).a * texture(uShape, suv + jit - vec2(0, px.y * 1.6)).a);
    // nur auf der Seite, die das Backlight trifft – wie ein schmaler Lichtsaum, kein Umriss
    float lit = smoothstep(-.1, .5, dot(normalize(N.xy + 1e-4), normalize(R.xy)));
    float thin = (1. - inner) * smoothstep(.45, .8, cov) * lit;
    vec3 edgeCol = mix(uRim, vec3(1.), .3);
    base = mix(base, edgeCol, thin * .75 * uEdge);
    emis += edgeCol * thin * .6 * uEdge * glowP + accCol * accentGlow;
    col = mix(col, base + emis, a); bodyCol = base + emis;
    // transparente Objekte: jeder Pinselstrich hat (nach Zufallswert/Seed) eine eigene Deckkraft – manche fast klar, manche dicht
    strokeF = clamp(1. + (hash(vec2(PS.x * 93.1 + uTSeed * 7.31, PS.y * 41.7 + uTSeed * 3.17)) - .5) * 2. * uTVar, 0., 2.);
  }

  // transparente Objekte: nur der Körper, Deckkraft pro Objekt (im Alpha-Kanal der 2. Ebene)
  if (uLayer > .5) { o = vec4(bodyCol, a * strokeF * .5); return; }   // Alpha = Abdeckung × Strich-Faktor / 2
  o = vec4(col, a);                      // Alpha = Objekt-Abdeckung (für Schärfe/Unschärfe)
}`;


// Abschluss: Glas (Brechung, Farbsäume, Transparenz, gemalte Kanten und Glanzstriche) + Konstruktionslinien
const FS_COMP = FS_SCENE.slice(0, FS_SCENE.indexOf("void main(){")) + `
uniform sampler2D uScene, uGN, uGF, uGC, uGO, uLn, uTL, uTLB, uAC, uAM, uTN, uTNB; uniform float uHasGlass, uHasTrans, uRefr, uDisp, uClear, uSpec, uExit;
// Malschicht liegt in höherer Auflösung vor: 4 Abtastungen pro Pixel = geglättet, kein Flimmern
vec4 aa(sampler2D t, vec2 uv){ vec2 h = .25 / uRes;
  return .25 * (texture(t, uv + vec2(-h.x, -h.y)) + texture(t, uv + vec2(h.x, -h.y)) + texture(t, uv + vec2(-h.x, h.y)) + texture(t, uv + vec2(h.x, h.y))); }
// Ebene transparenter Körper abtasten: Farbe nach Deckung gewichtet (außerhalb ist die Farbe schwarz –
// ungewichtet würden Kanten und dünne Teile dunkel verschmieren)
vec4 aaL(sampler2D t, vec2 uv){ vec2 h = .25 / uRes; vec4 s = vec4(0.);
  for (int k = 0; k < 4; k++) { vec4 c = texture(t, uv + vec2(k == 0 || k == 2 ? -h.x : h.x, k < 2 ? -h.y : h.y)); s += vec4(c.rgb * c.a, c.a); }
  return vec4(s.rgb / max(s.a, 1e-4), s.a * .25); }
// Spektralfarben: Gewicht einer Wellenlänge (0 = Rot … 1 = Violett) für R, G, B
vec3 spectrum(float t){ float x = t * 4.6; return clamp(vec3(1.6 - abs(x - .6) * .9 + max(0., x - 3.6) * .7, 1.5 - abs(x - 2.) * .85, 1.5 - abs(x - 3.4) * .8), 0., 1.); }
// Hinter dem Objekt: 7 Wellenlängen, jede etwas anders gebrochen -> Regenbogensaum an den Kanten
vec3 spectralBehind(vec2 uv, vec2 off, vec2 split){
  vec3 acc = vec3(0.), ws = vec3(0.);
  for (int k = 0; k < 7; k++) { float t = float(k) / 6.; vec3 w = spectrum(t);
    acc += aa(uScene, uv - off - split * (t - .5) * 2.).rgb * w; ws += w; }
  return acc / max(ws, vec3(1e-4));
}
// weich gezeichnetes Normalenfeld: Mittel über eine Scheibe (Spirale aus 13 Punkten), nur wo Objekt ist.
// Facetten und Polygonkanten verschwinden, die Brechung verläuft wie durch eine Flüssigkeit.
vec3 softN(sampler2D t, vec2 uv, float r){
  vec3 acc = vec3(0.); vec2 a = vec2(r * uRes.y / uRes.x, r);
  for (int k = 0; k < 13; k++) { float fk = float(k), rr = sqrt((fk + .5) / 13.), an = fk * 2.39996;
    vec4 s = texture(t, uv + vec2(cos(an), sin(an)) * rr * a);
    float w = s.a * (1.2 - rr); acc += vec3((s.rg * 2. - 1.) * w, w); }
  return vec3(acc.xy / max(acc.z, 1e-4), acc.z);
}
float softSpread(vec2 uv, float r){
  float acc = 0., ws = 0.; vec2 a = vec2(r * uRes.y / uRes.x, r);
  for (int k = 0; k < 9; k++) { float fk = float(k), rr = sqrt((fk + .5) / 9.), an = fk * 2.39996;
    vec2 q = uv + vec2(cos(an), sin(an)) * rr * a; vec4 M = texture(uAM, q); float w = step(.002, texture(uAC, q).r);
    acc += max(0., M.r - (1. - M.g)) * 4. * w; ws += w; }
  return acc / max(ws, 1e-4);
}
void main(){
  vec2 asp = vec2(uRes.x / uRes.y, 1.);
  vec2 suv = flowUv(vUv);
  vec4 S0 = aa(uScene, vUv); vec3 c = S0.rgb; float fm = S0.a;   // fm: Objekt im Fokus
  if (uHasTrans > .5) {
    vec4 TL = aaL(uTL, vUv), TB0 = aaL(uTLB, vUv);
    if (TL.a > .01 || TB0.a > .01) {
      // Schichten wie bei echtem Glas: jede weitere Fläche deckt mehr, eng beieinander liegende Flächen noch mehr
      vec4 AC = texture(uAC, suv), AM = texture(uAM, suv);
      float n = max(1., floor(AC.r * 16. + .5)), aAvg = clamp(AC.a * 16. / n, 0., 1.);
      float spread = max(0., AM.r - (1. - AM.g)) * 4.;                    // Abstand vorderste–hinterste Fläche (Welteinheiten)
      // vordere Fläche deckt mit ihrer eigenen Deckkraft; alle Flächen dahinter zusammen bilden die gemalte Rückwand
      float close = n > 1.5 ? exp(-spread / .22) : 0.;
      float alpha = clamp(aAvg * TL.a * 2., 0., 1.);
      float nb = n - 1., aBack = nb > .5 ? 1. - pow(1. - aAvg, nb) : 0.;
      aBack += (1. - aBack) * close * .45 * step(.5, nb);
      // Kanten brechen das Licht: Dahinterliegendes wird verkrümmt, Farben spalten auf (zur Mitte hin schwächer)
      vec4 TNs = texture(uTN, suv);
      vec2 nxy = TNs.a > .5 ? TNs.rg * 2. - 1. : vec2(0.);         // ohne Fläche keine Brechung (leerer Puffer hieße sonst Normale (−1,−1))
      float fres = pow(1. - sqrt(max(0., 1. - dot(nxy, nxy))), 1.4);
      vec2 off = nxy * uRefr * (.15 + 1.7 * fres) / asp;
      // Aufspaltung in Spektralfarben: am Rand stark, zur Mitte hin fast null
      vec2 split = (off * uDisp + nxy * .035 * uSpec * fres / asp);
      // Eintritt: die Rückwand wird durch die Vorderseite gesehen -> um die Eintrittsbrechung verschoben
      vec2 offIn = off * (.35 + .65 * step(.001, TL.a));
      // Weg durch das Medium: hinter der Vorderseite läuft das Licht schräg weiter -> die Rückwand erscheint
      // verschoben und verkrümmt, umso mehr, je dicker das Objekt an dieser Stelle ist
      // Glättungsradius wächst mit der Stärke: starke Brechung = großräumig, weich, flüssig
      float rad = .006 + .02 * min(uExit, 2.);
      vec2 nS = nxy; float sp = spread;
      if (uExit > .001) { vec3 sN = softN(uTN, suv, rad); nS = mix(nxy, sN.xy, smoothstep(0., .2, sN.z)); sp = softSpread(suv, rad); }
      float fS = pow(1. - sqrt(max(0., 1. - min(dot(nS, nS), 1.))), 1.4);
      float path = .35 + min(sp * 2.5, 1.6);
      // sanfte Kurve statt linear: große Werte laufen weich aus, statt Muster zu zerreißen
      float amt = uExit / (1. + .35 * uExit);
      vec2 offMid = nS * amt * .055 * (.3 + 1.2 * fS) * path / asp * smoothstep(0., .3, TL.a * 2.);
      offIn += offMid;
      // Rückwand entlang der Verschiebung verwischt abtasten (Schliere statt harter Kante)
      vec4 TB = vec4(0.);
      if (uExit > .001) { for (int k = 0; k < 5; k++) { float f = .7 + float(k) * .15; vec4 tb = aaL(uTLB, vUv - off * (.35 + .65 * step(.001, TL.a)) - offMid * f); float wk = 1. - abs(f - 1.); TB += vec4(tb.rgb * tb.a, tb.a) * wk; } TB.rgb /= max(TB.a, 1e-4); TB.a /= 4.1; }
      else TB = aaL(uTLB, vUv - offIn);
      // Austritt: das Licht verlässt das Objekt an der Rückwand und knickt dort erneut ab.
      // Je länger der Weg durch das Medium (Abstand Vorder-/Rückfläche), desto stärker die Verschiebung.
      vec2 offOut = vec2(0.);
      if (uExit > .001 && TB.a > .001) {
        vec3 sB = softN(uTNB, flowUv(vUv - offIn), rad * 1.3); vec2 nb2 = sB.xy * smoothstep(0., .2, sB.z);
        float fb = pow(1. - sqrt(max(0., 1. - min(dot(nb2, nb2), 1.))), 1.2);
        offOut = -nb2 * amt * .09 * (.25 + 1.5 * fb) * path / asp * smoothstep(0., .3, TB.a * 2.);
      }
      aBack = clamp(aBack * TB.a * 2., 0., 1.);
      vec2 offAll = offIn + offOut;
      // Farbaufspaltung summiert sich über beide Grenzflächen
      split += offOut * (uDisp + .6 * uSpec);
      vec3 behind = spectralBehind(vUv, offAll, split);
      c = mix(c, behind, smoothstep(0., .35, max(TL.a, TB.a) * 2.));
      c = mix(c, TB.rgb, aBack);                                  // Rückwand (mit ihren eigenen Pinselstrichen)
      // auch die Kante des Objekts selbst fächert in Spektralfarben auf
      vec3 body = TL.rgb;
      if (uSpec > .001) {
        vec2 bs = nxy * .02 * uSpec * fres / asp; vec3 acc = vec3(0.), ws = vec3(0.);
        for (int k = 0; k < 5; k++) { float t = float(k) / 4.; vec3 w = spectrum(t); vec4 tl = aaL(uTL, vUv - bs * (t - .5) * 2.); acc += tl.rgb * w * step(.001, tl.a); ws += w * step(.001, tl.a); }
        body = mix(body, acc / max(ws, vec3(1e-4)), smoothstep(.15, .6, fres) * step(.001, ws.g));
      }
      c = mix(c, body, alpha);
      fm = max(fm, smoothstep(0., .35, max(TL.a, TB.a) * 2.));
      // Prisma-Saum: an der Kante fächert das Licht sichtbar von Rot (außen) bis Violett (innen) auf
      float rimT = smoothstep(.25, .9, fres);
      c += spectrum(1. - rimT) * smoothstep(.2, .55, fres) * (1. - smoothstep(.9, 1., fres) * .5) * uSpec * .22 * smoothstep(0., .4, TL.a * 2.);
    }
  }
  if (uHasGlass > .5) {
    vec2 px = 1. / uRes;
    vec4 G = texture(uGN, suv);
    float cov = (G.a + texture(uGN, suv + vec2(px.x, 0)).a + texture(uGN, suv - vec2(px.x, 0)).a
               + texture(uGN, suv + vec2(0, px.y)).a + texture(uGN, suv - vec2(0, px.y)).a) / 5.;
    if (cov > .001) {
      vec2 nxy = G.rg * 2. - 1.;
      vec3 N = normalize(vec3(nxy, sqrt(max(0., 1. - dot(nxy, nxy)))));
      vec4 PS = texture(uGO, suv);                                 // Strich aus dem 3D-Durchgang
      float fres = pow(1. - max(N.z, 0.), 1.6);
      // Brechung: der Hintergrund wird durch die Wölbung verschoben – pro Pinselstrich leicht anders (gemalt)
      vec2 off = (nxy * uRefr * (.55 + fres) + (vec2(PS.x, PS.y) - .5) * .008 * uChaos) / asp;
      // Farbsäume (chromatische Aberration): Rot, Grün, Blau unterschiedlich stark gebrochen
      vec3 refr = spectralBehind(vUv, off, off * uDisp + nxy * .035 * uSpec * fres / asp);
      vec4 GC = texture(uGC, suv);
      // Glasfarbe: eigene Farbe aus der Datei oder ein Hauch der Farbwelt (Referenz: Grau-Mauve mit grünlichen Kanten)
      vec3 tint = GC.a > .5 ? GC.rgb : mix(vec3(.9), schemeCol(uBase, .7, .5, PS.x, PS.y), .35);
      float la = uLightAng + uLightWander * .35 * sin(uPhase * TAU) + uSpin * uPhase * TAU;
      vec3 L = normalize(vec3(cos(la), sin(la), .6));
      // undurchsichtiger, gemalter Glaskörper (für weniger Durchsicht)
      float v = clamp(.35 + .45 * dot(N, L) + (PS.x - .5) * .5 * uChaos, 0., 1.);
      vec3 body = schemeCol(GC.a > .5 ? GC.rgb : uBase, floor(v * 4. + .5) / 4., .6, PS.x, PS.y);
      body = mix(vec3(dot(body, vec3(.3, .59, .11))), body, .55);
      vec3 gcol = mix(body, refr * mix(vec3(1.), tint, .6), uClear) * (.93 + (PS.x - .5) * .16 * uChaos);
      // Kanten: kühler Saum aus Akzent- und Backlight-Farbe, in Strichen
      vec3 edgeTint = mix(ramp(uRampB, .8), uRim, .45);
      gcol = mix(gcol, edgeTint * 1.15, smoothstep(.3, .9, fres + (PS.y - .5) * .35) * .6);
      // Glanz nur als Pinselstriche
      float hl = strokeHighlight(N, L, PS, uGloss * .8, .05);
      gcol = mix(gcol, mix(vec3(1., .97, .98), edgeTint, .25), hl * .8);
      float a = smoothstep(.12, .88, cov + (noise(vUv * asp * 26.) - .5) * .18 * uChaos);
      c = mix(c, gcol, a);
      fm = max(fm, a);
    }
  }
  // weiße Konstruktionslinien: 3D-Geometrie (Ellipsen, Meridiane, Achse), auch über das Objekt hinaus, max. 1 Pixel
  float cl = texture(uLn, suv).a;
  c = mix(c, vec3(.97, .95, .93), clamp(cl, 0., 1.) * uLines);
  fm = max(fm, clamp(cl, 0., 1.) * uLines);
  o = fin(vec4(c, clamp(fm, 0., 1.))); o.rgb = max(o.rgb, 0.);
}`;

const VS_GEO = `#version 300 es
// Echte 3D-Modelle: Position und Normale im Raum, Parameter (u = rundherum, v = entlang) für Konstruktionslinien
layout(location=0) in vec3 aPos;      // x, y, z
layout(location=1) in vec4 aG;        // nx, ny, nz, Linien-Gewicht
layout(location=2) in vec4 aT;        // u, v, Mittelpunkt x, y
layout(location=3) in float aAcc;
layout(location=4) in vec4 aCol;      // eigene Farbe (a = vorhanden)
uniform mat4 uProj; uniform float uRotX, uRotY, uIndiv, uPhase, uBreathZ, uFloatY;
out vec3 vN; out vec2 vT, vUV; out float vH, vAcc, vLw, vZ; out vec4 vCol; out vec2 vObj; flat out float vLayer;
mat3 rx(float a){ float c = cos(a), s = sin(a); return mat3(1,0,0, 0,c,s, 0,-s,c); }
mat3 ry(float a){ float c = cos(a), s = sin(a); return mat3(c,0,-s, 0,1,0, s,0,c); }
void main(){
  vec3 c = vec3(aT.zw, 0.);
  vec3 p = c + (aPos - c) * (1. + uBreathZ * .25);
  vec3 n0 = normalize(aG.xyz), n = n0;
  // jedes Objekt wackelt leicht um seinen eigenen Mittelpunkt (versetzt, loopt)
  float ph = uPhase * 6.2831853 + aT.z * 7. + aT.w * 5.;
  mat3 Ri = ry(uIndiv * sin(ph)) * rx(uIndiv * .6 * cos(ph));
  p = c + Ri * (p - c); n = Ri * n;
  mat3 R = ry(uRotY) * rx(uRotX);
  p = R * p; n = R * n; p.y += uFloatY;          // Schweben: das Objekt selbst bewegt sich
  // Strichrichtung: entlang der Rundung (Meridian) in der Ruhelage -> Striche kleben am Körper
  vec3 around = cross(vec3(0., 1., 0.), n0);
  vec3 mer = length(around) > 1e-3 ? cross(n0, normalize(around)) : vec3(0., 1., 0.);
  vT = mer.xy * .8;
  vN = n; vH = n.z; vAcc = aAcc; vLw = aG.w; vUV = aT.xy;
  vLayer = aCol.a > 1.5 ? aCol.a - 2. : -1.;            // Textur-Ebene (pro Pixel), sonst Farbe pro Punkt
  vCol = vec4(aCol.rgb, min(aCol.a, 1.));
  vObj = aPos.xy + vec2(aPos.z * .6, aPos.z * .3);
  vZ = clamp((4. - p.z - 2.) / 4., 0., 1.);            // Abstand zur Kamera, 0..1 (≈ 4 Welteinheiten)
  gl_Position = uProj * vec4(p - vec3(0., 0., 4.), 1.);
}`;
const FS_GEO = `#version 300 es
precision highp float;
precision highp int;
in vec3 vN; in vec2 vT, vUV; in float vH, vAcc, vLw, vZ; in vec4 vCol; in vec2 vObj; flat in float vLayer;
uniform float uLineW, uLineU, uLineV, uHasTex, uTrans, uStroke, uBVar, uPeel; uniform highp sampler2DArray uTex;
uniform sampler2D uAMt; uniform vec2 uGeoRes;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
` + STROKES + `
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2; layout(location=3) out vec4 o3;
// eine Schar feiner Linien (höchstens 1 Pixel breit im fertigen Bild), Moiré wird ausgeblendet
float lines(float x){
  float fw = fwidth(x), d = abs(fract(x + .5) - .5) / max(fw, 1e-5);
  return (1. - smoothstep(uLineW * .5 - .5, uLineW * .5 + .5, d)) * clamp(1.6 - fw * 5., 0., 1.);
}
void main(){
  vec3 n = normalize(vN); if (n.z < 0.) n = -n;   // Innenseite (offenes Glas) nicht falsch dunkel
  o0 = vec4(n.xy * .5 + .5, clamp(vH, 0., 1.), 1.);
  vec2 t = vT; float l = length(t); t = l > 1e-4 ? t / l * min(1., l) : vec2(0.);
  float ln = 0.;
  if (vLw > 0.) ln = max(uLineU > 0. ? lines(vUV.x * uLineU) : 0., uLineV > 0. ? lines(vUV.y * uLineV) : 0.) * vLw;
  // Pinselstriche direkt auf der 3D-Oberfläche (exakte Objektkoordinaten -> nichts springt oder flackert)
  vec2 dir = normalize(mix(normalize(vec2(.8, .35)), t / max(length(t), 1e-3), smoothstep(.05, .5, length(t))));
  float sz = uStroke * 9.;
  // Bildpunkt-Größe auf der Oberfläche: feines Ausfransen nur, wenn es mindestens ~2 Pixel groß ist
  vec2 ddx = dFdx(vObj), ddy = dFdy(vObj);
  float det = 1. - smoothstep(.02, .08, length(abs(ddx) + abs(ddy)) * sz * 4.6);
  vec2 sloc; float layerK;
  vec4 PS = paintStrokes(vObj, dir, sz, det, sloc, layerK);
  // Borsten: Rillen quer zum Strich. Nur so fein, wie das Bild sie darstellen kann (sonst flackern sie):
  // Rillenabstand in Pixeln = Strichbreite / Rillenzahl / Pixelgröße -> unter ~2 Pixeln ausblenden
  float cellK = 1. / (sz * layerK);                                   // Zellgröße der sichtbaren Schicht
  float bristleAmp = smoothstep(1.8, 4., (.42 * cellK / 5.) / max(length(abs(ddx) + abs(ddy)), 1e-6));
  float bristle = (noise(vec2(sloc.x * 3. + PS.x * 9., sloc.y * 5. + PS.y * 7.)) - .5) * (.6 + .6 * smoothstep(.2, 1., sloc.x)) * bristleAmp;
  // Kantenglättung auf der Oberfläche: nahe einer Strichkante 4 weitere Unterpunkte auswerten und mitteln
  // (nur dort – im Inneren der Striche bleibt es bei einem Punkt)
  if (PS.w > .72) {
    vec4 acc = PS; float br = bristle;
    for (int k = 0; k < 4; k++) {
      vec2 o = k == 0 ? vec2(-.375, -.125) : k == 1 ? vec2(.125, -.375) : k == 2 ? vec2(.375, .125) : vec2(-.125, .375);
      vec2 sl; float lk;
      vec4 q = paintStrokes(vObj + ddx * o.x + ddy * o.y, dir, sz, det, sl, lk);
      acc += q; br += (noise(vec2(sl.x * 3. + q.x * 9., sl.y * 5. + q.y * 7.)) - .5) * (.6 + .6 * smoothstep(.2, 1., sl.x)) * bristleAmp;
    }
    PS = acc / 5.; bristle = br / 5.;
  }
  // weiches Rauschen auf der Oberfläche: verbiegt die Licht- und Farbstufen-Grenzen, damit sie nie rund/geometrisch wirken
  float wob = noise(vObj * 2.3 + 7.1) * .6 + noise(vObj * 5.7 + 3.3) * .4;
  o1 = vec4(clamp(bristle * .5 + .5, 0., 1.), wob, floor(vAcc + .5) / 15., uTrans > .5 ? vLw : ln);   // Borsten, –, Akzent+Material, Linie/Deckkraft
  o2 = vCol;
  if (vLayer > -.5 && uHasTex > .5) o2 = vec4(texture(uTex, vec3(vUV, vLayer)).rgb * vCol.rgb, 1.);   // echte Textur, scharf pro Pixel
  o3 = PS;   // sichtbarer Strich: Zufallswerte (Helligkeit, Farbton, Sättigung) + Kante
  // hintere Schicht: alles verwerfen, was nicht die hinterste transparente Fläche ist (Schichtmessung: max. Tiefe)
  if (uPeel > .5 && vZ < texture(uAMt, gl_FragCoord.xy / uGeoRes).r - 1.5 / 255.) discard;
}`;
// Schichtmessung für transparente Objekte: Modus 0 zählt Flächen + Deckkraft (addieren), Modus 1 nächste/fernste Fläche (Maximum)
const FS_ACC = `#version 300 es
precision highp float;
precision highp int;
in float vLw, vZ; uniform float uMode;
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;   // Ebene 0: Anzahl + Deckkraft, Ebene 1: Tiefen
void main(){ o0 = vec4(1. / 16., 0., 0., vLw / 16.); o1 = vec4(vZ, 1. - vZ, 0., 0.); }`;
// Konstruktionslinien: jedes Segment ein schmales Viereck im Bildraum (genau 1 Pixel im fertigen Bild, geglättet)
const VS_LINE = `#version 300 es
layout(location=0) in vec3 aA; layout(location=1) in vec3 aB; layout(location=2) in vec3 aC;   // Start, Ende, (Mitte x, y, Stärke)
uniform mat4 uProj; uniform float uRotX, uRotY, uIndiv, uPhase, uBreathZ, uFloatY, uLineW; uniform vec2 uView;
out float vD, vA;
mat3 rx(float a){ float c = cos(a), s = sin(a); return mat3(1,0,0, 0,c,s, 0,-s,c); }
mat3 ry(float a){ float c = cos(a), s = sin(a); return mat3(c,0,-s, 0,1,0, s,0,c); }
vec4 xf(vec3 p0){
  vec3 c = vec3(aC.xy, 0.);
  vec3 p = c + (p0 - c) * (1. + uBreathZ * .25);
  float ph = uPhase * 6.2831853 + aC.x * 7. + aC.y * 5.;
  p = c + ry(uIndiv * sin(ph)) * rx(uIndiv * .6 * cos(ph)) * (p - c);
  p = ry(uRotY) * rx(uRotX) * p; p.y += uFloatY;
  vec4 q = uProj * vec4(p - vec3(0., 0., 4.), 1.); q.z -= .003 * q.w;   // minimal vor der Oberfläche
  return q;
}
void main(){
  int id = gl_VertexID; float end = (id == 1 || id == 2 || id == 4) ? 1. : 0., side = (id == 2 || id == 4 || id == 5) ? 1. : -1.;
  vec4 a = xf(aA), b = xf(aB), p = mix(a, b, end);
  vec2 sa = a.xy / a.w * uView, sb = b.xy / b.w * uView, d = sb - sa; float l = length(d);
  d = l > 1e-5 ? d / l : vec2(1., 0.);
  vec2 off = vec2(-d.y, d.x) * side * (uLineW * .5 + 1.) + d * (end * 2. - 1.) * 1.;
  p.xy += off / uView * p.w;
  vD = side * (uLineW * .5 + 1.); vA = aC.z;
  gl_Position = p;
}`;
const FS_LINE = `#version 300 es
precision highp float;
precision highp int;
in float vD, vA; uniform float uLineW, uLineK;
layout(location=1) out vec4 o1;
void main(){ o1 = vec4(0., 0., 0., clamp(uLineW * .5 + .5 - abs(vD), 0., 1.) * vA * uLineK); }`;
function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}

const FS_BRIGHT = COMMON + `uniform sampler2D uTex; uniform float uThresh;
void main(){ vec3 c = fin(texture(uTex, vUv)).rgb; float l = max(c.r, max(c.g, c.b)); o = vec4(c * smoothstep(uThresh, uThresh + .25, l), 1.); }`;
const FS_BLUR = COMMON + `uniform sampler2D uTex; uniform vec2 uDir;
void main(){ vec4 s = texture(uTex, vUv) * .227;
  s += (texture(uTex, vUv + uDir * 1.385) + texture(uTex, vUv - uDir * 1.385)) * .316;
  s += (texture(uTex, vUv + uDir * 3.231) + texture(uTex, vUv - uDir * 3.231)) * .070;
  o = fin(s); }`;
// Hintergrund ohne Objekt (für die Unschärfe): Farbe × (1 − Objekt), Alpha = 1 − Objekt  (9 Abtastungen -> ruhig)
const FS_DOFPREP = COMMON + `uniform sampler2D uTex; uniform vec2 uSrc; uniform float uMode;
void main(){ vec4 acc = vec4(0.);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec4 c = fin(texture(uTex, vUv + vec2(x, y) * uSrc)); c.a = clamp(c.a, 0., 1.);
    float w = uMode > .5 ? c.a : 1. - c.a; acc += vec4(c.rgb * w, w); }
  o = acc / 9.; }`;
// Lensflare: helle Glanzstriche werfen Geisterbilder (an der Bildmitte gespiegelt), einen Lichtring und einen
// waagerechten Streifen – mit leichter Farbaufspaltung wie bei einem echten Objektiv
const FS_FLARE = COMMON + `uniform sampler2D uTex; uniform vec2 uRes; uniform vec3 uTintA, uTintB;
vec3 hot(vec2 uv){ if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) return vec3(0.);
  vec3 c = texture(uTex, uv).rgb; float l = max(c.r, max(c.g, c.b)); return c * smoothstep(.03, .25, l) * 2.6; }
vec3 hotCA(vec2 uv, vec2 d){ return vec3(hot(uv + d).r, hot(uv).g, hot(uv - d).b); }
vec3 spec(float t){ float x = t * 4.6; return clamp(vec3(1.6 - abs(x - .6) * .9 + max(0., x - 3.6) * .7, 1.5 - abs(x - 2.) * .85, 1.5 - abs(x - 3.4) * .8), 0., 1.); }
void main(){
  vec2 asp = vec2(uRes.x / uRes.y, 1.);
  vec2 uv = 1. - vUv, gv = (vec2(.5) - uv) * .38; vec2 dn = normalize(gv + 1e-5);
  vec3 r = vec3(0.);
  highp float sz[5]; sz[0] = 1.; sz[1] = .45; sz[2] = -.5; sz[3] = 2.1; sz[4] = 1.45;
  for (int i = 0; i < 5; i++) {
    vec2 s = uv + gv * sz[i] * 1.6;
    float w = pow(max(0., 1. - length((vec2(.5) - s) * asp) / .75), 4.);
    r += hotCA(s, dn * .006 * float(i + 1)) * w * mix(uTintA, uTintB, float(i) / 4.) * .9;
  }
  vec2 hs = uv + dn * .32 / asp;                                   // Lichtring
  float hw = pow(max(0., 1. - length((vec2(.5) - hs) * asp) / .6), 5.);
  r += hotCA(hs, dn * .012) * hw * spec(fract(length(vUv - .5) * 3.)) * 1.2;
  vec3 st = vec3(0.);                                              // anamorpher Streifen
  for (int k = -10; k <= 10; k++) { float fk = float(k); st += hot(vUv + vec2(fk * .028, 0.)) * exp(-abs(fk) * .22); }
  r += st * .07 * mix(vec3(1.), uTintB, .5);
  o = fin(vec4(r, 1.)); }`;
// Tiefe: unscharfe Pinselstriche im Vorder- bzw. Hintergrund in den Farben des Objekts (Parallaxe, nahtloser Loop)
const FS_DEPTH = COMMON + `uniform sampler2D uSpill; uniform vec2 uRes; uniform float uPhase, uFg, uSeed;
uniform float uScale, uPres, uDrift, uAir, uFill, uOpa, uSub, uLen; uniform vec2 uDark, uCam;
uniform vec3 uRampA[5], uRampB[5], uRim, uBg1;
vec3 rampC(highp vec3 r[5], float t){ t = clamp(t, 0., 1.) * 4.; int i = int(min(floor(t), 3.)); return mix(r[i], r[i + 1], t - float(i)); }
float seg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.); return length(pa - ba * h); }
// Eine Tiefenebene unscharfer Pinselstriche. Jede Ebene hat eigene Größe, Dichte, Helligkeit, Luftperspektive und Parallaxe.
void main(){
  vec2 asp = vec2(uRes.x / uRes.y, 1.), P = vUv * asp;
  float a0 = uPhase * TAU;
  P += uCam * uDrift;                                              // Parallaxe nur aus der Objektbewegung (keine Eigenbewegung)
  // Farben des Objekts (gemittelt über das Bild) – Striche greifen sie auf
  vec4 g = vec4(0.); for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++) g += texture(uSpill, vec2(.25 + .25 * float(x), .25 + .25 * float(y)));
  vec3 objC = g.a > .01 ? g.rgb / g.a : rampC(uRampA, .5);
  // hinterste Ebene: vollflächig grundiert (gemalte Farbfläche mit leichtem Verlauf), Striche darüber
  vec4 acc = vec4(0.);
  if (uFill > .5) {
    float n = smoothstep(.25, .75, fbm(P * .9 + uSeed));
    vec3 base = mix(rampC(uRampA, .1 + .35 * n), objC, .25) * mix(uDark.x, uDark.y, n) * .6;   // Grund dunkler -> Striche heben sich ab
    acc = vec4(mix(base, uBg1, uAir), 1.);
  }
  for (int L = 0; L < 3; L++) { if (float(L) >= uSub) break;
    float sd = uSeed + float(L) * 31.7 + uFg * 101. + uScale * 7.;
    float sc = uScale * (1. + float(L) * .45);
    vec2 q = P * sc + sd;
    vec2 i = floor(q);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 id = i + vec2(x, y);
      float h1 = hash(id), h2 = hash(id + 7.3), h3 = hash(id + 13.1), h4 = hash(id + 21.7), h5 = hash(id + 33.3);
      vec2 cs = ((id + vec2(h1, h2)) - sd) / sc;
      vec2 cd = (cs / asp - .5) / vec2(.5, .5);
      float pres = (h4 < uPres ? 1. : 0.) * (uFg > .5 ? smoothstep(.3, .75, length(cd * vec2(1.15, 1.))) : 1.);
      if (pres < .01) continue;
      // --- echter Pinselstrich: gebogene Bahn, satter Ansatz, auslaufendes Ende mit Trockenpinsel,
      //     Borstenrillen entlang der Zugrichtung, ausgefranste Ränder, zwei Farben ineinander verstrichen
      float an = 1.5708 + (h3 - .5) * 1.3;                         // eher steil, wie die Referenz
      // Form wie ein echter Flachpinsel-Abdruck: gedrungen (Länge ≈ 3–5 × Breite), fast gerade,
      // stumpfer, leicht unregelmäßiger Ansatz, parallele, leicht wellige Ränder, Ende franst in Borsten aus
      float L2 = mix(.42, .8, h5) * uLen;                           // halbe Länge
      vec2 dn = vec2(cos(an), sin(an)), pp = vec2(-dn.y, dn.x);
      float w = mix(.17, .3, h2) * uLen;                            // halbe Breite
      float h6 = hash(id + 47.9), h7 = hash(id + 52.1), h8 = hash(id + 61.3);
      float soft = mix(.1, .95, h6 * h6);                          // jeder Strich eigene Unschärfe -> vielfältige Tiefe
      vec2 loc = q - id - vec2(h1, h2);
      float t = dot(loc, dn) / (2. * L2) + .5;                     // 0 = Ansatz … 1 = Ende
      if (t < -.4 || t > 1.4 || abs(dot(loc, pp)) > w * 2.6) continue;   // weit außerhalb: nichts zu malen (verhindert Division durch ~0)
      float s2 = (t - .5) * 2., bend = (h7 - .5) * .18 * L2;        // nur ein Hauch Krümmung
      float vAc = dot(loc, pp) - bend * (1. - s2 * s2);
      float v = vAc / (w * (1. - .12 * t));                         // Pinsel wird zum Ende minimal schmaler
      // Borsten: Rillen entlang der Zugrichtung
      float br = noise(vec2(t * 2.2 + h8 * 9., v * 7. + h1 * 40.)) * .65 + noise(vec2(t * 5., v * 19. + h2 * 30.)) * .35;
      br = mix(br, .5, soft * .8);                                  // weiche (ferne) Striche verlieren ihre Struktur
      // Ränder: parallel, nur leicht wellig + einzelne abstehende Borsten
      float wob = (noise(vec2(t * 3.5 + h3 * 20., sign(v) * 3.)) - .5) * .16 + (br - .5) * .12;
      float inside = 1. - smoothstep(1. + wob - .06 - soft * .8, 1. + wob + .04 + soft * .5, abs(v));
      // Ansatz: stumpf, leicht schräg und unregelmäßig (wo der Pinsel aufgesetzt wurde)
      float tS = .02 + (h8 - .5) * .1 * v + (noise(vec2(v * 2.5, h7 * 13.)) - .5) * .06;
      // Ende: jede Borstengruppe endet woanders -> ausgefranstes Ende
      float tE = mix(.84, 1., noise(vec2(v * 11. + h5 * 17., 1.7)) * .6 + noise(vec2(v * 3. + h5 * 5., 4.1)) * .4) - (1. - br) * .05;
      float ends = smoothstep(tS - .02 - soft * .2, tS + .03, t) * (1. - smoothstep(tE - .04, tE + .03 + soft * .25, t));
      // Farbe geht aus: im letzten Drittel reißt der Strich in Borstenlinien auf (Trockenpinsel)
      float load = 1. - smoothstep(.45, 1., t) * mix(.5, .9, h7);
      float dry = smoothstep(1. - load - .1, 1. - load + .1, br);
      float al = inside * ends * mix(1., dry, 1. - soft * .7) * pres;
      al *= mix(1., .85, smoothstep(.15, .9, t)) * (1. - soft * .3);   // Ansatz deckt am stärksten
      // Farbe: zwei Töne ineinander verstrichen, entlang der Borsten
      vec3 c1 = mix(rampC(uRampA, h3 * .9 + .05), objC, .45);
      vec3 c2 = mix(rampC(uRampA, fract(h3 + .3 + h8 * .3) * .9 + .05), objC, .3);
      float mixS = smoothstep(.35, .65, noise(vec2(t * 1.3 + h5 * 7., v * 3.5 + h7 * 11.)));
      vec3 col = mix(c1, c2, mixS * .7);
      col = mix(col, mix(rampC(uRampB, h1), uRim, .5), step(.82, h5) * .7);
      col *= mix(uDark.x, uDark.y, h2);
      col *= .86 + .28 * br;                                       // Rillen dunkler, Grate heller
      col *= 1. + .12 * smoothstep(.55, .9, abs(v)) * (1. - soft); // Farbwulst am Rand fängt Licht
      col = mix(col, uBg1, uAir);                                  // Luftperspektive: je weiter weg, desto mehr Dunst
      acc = mix(acc, vec4(col, 1.), clamp(al, 0., 1.) * uOpa);
    }
  }
  o = fin(acc); }`;
const FS_FINAL = COMMON + `uniform sampler2D uScene, uBloom, uBloom2, uDofT, uSpillT, uBgS, uBgM, uBgF, uFgS, uFlareT;
uniform float uBloomAmt, uPhase, uDof, uDepth, uAmb, uFlare; uniform vec2 uRes;
void main(){
  vec4 S = texture(uScene, vUv); float m = S.a;
  vec3 sharp = S.rgb;
  // Unschärfe: Umgebung weich, nur das Objekt bleibt scharf
  vec4 D = texture(uDofT, vUv); vec3 bgB = D.rgb / max(D.a, 1e-3);
  vec3 back = mix(sharp, bgB, uDof * smoothstep(.05, .4, D.a));
  // Umgebungslicht: das Objekt färbt seine Umgebung dezent ein (diffuses Streulicht)
  vec4 SP = texture(uSpillT, vUv); vec3 spc = SP.rgb / max(SP.a, 1e-3);
  float lum = dot(back, vec3(.3, .59, .11));
  back = mix(back, spc * (lum * 1.6 + .08), clamp(SP.a * 1.4, 0., 1.) * uAmb * .35);
  back += spc * SP.a * uAmb * .12;
  // Hintergrund-Pinselstriche (unscharf, hinter dem Objekt)
  // Hintergrund-Pinselstriche in drei Tiefen, von fern nach nah übereinander (fern = unschärfste, deckt vollflächig)
  float dk = min(1., uDepth * 1.3);
  vec4 BF = texture(uBgF, vUv); back = mix(back, BF.rgb / max(BF.a, 1e-3), clamp(BF.a, 0., 1.) * dk);
  vec4 BM = texture(uBgM, vUv); back = mix(back, BM.rgb / max(BM.a, 1e-3), clamp(BM.a * (.7 + uDepth), 0., 1.) * dk);
  vec4 BG = texture(uBgS, vUv); back = mix(back, BG.rgb / max(BG.a, 1e-3), clamp(BG.a * (.7 + uDepth), 0., 1.) * dk);
  // Umgebungslicht auch auf den Strichen
  back = mix(back, spc * (dot(back, vec3(.3, .59, .11)) * 1.6 + .08), clamp(SP.a * 1.4, 0., 1.) * uAmb * .25);
  back *= .74;                                                         // Umgebung insgesamt dunkler -> Objekt leuchtet heraus
  vec3 c = mix(back, sharp, m);
  // Glühen und Lensflare sanft begrenzt: egal wie hell die Glanzstellen sind, sie überstrahlen nie das Bild
  vec3 bl = texture(uBloom, vUv).rgb * uBloomAmt + texture(uBloom2, vUv).rgb * uBloomAmt * .35;
  c += bl / (1. + bl * 1.2);
  // Vordergrund-Pinselstriche (sehr unscharf, vor allem)
  // Vordergrund wird um das Objekt herum ausgespart (weiche Maske aus der verteilten Objekt-Abdeckung)
  float keep = max(m, smoothstep(.015, .16, SP.a));
  vec4 FG = texture(uFgS, vUv); c = mix(c, FG.rgb / max(FG.a, 1e-3), clamp(FG.a * (1. + uDepth), 0., 1.) * min(1., uDepth * 1.4) * (1. - keep));
  vec3 fl = texture(uFlareT, vUv).rgb * uFlare; c += fl / (1. + fl * 2.5) * .8;
  vec2 d = vUv - .5; c *= 1. - dot(d, d) * .9;                        // Vignette
  c = c / (1. + c * .15);                                              // sanfte Spitzlichter
  o = vec4(pow(max(c, 0.), vec3(.95)), 1.); }`;

class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true, antialias: false });
    if (!gl) throw new Error("Dein Browser unterstützt kein WebGL2. Bitte Chrome oder Edge verwenden.");
    this.gl = gl; this.canvas = canvas;
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.quad = buf;
    this.progs = { scene: this.prog(FS_SCENE), bright: this.prog(FS_BRIGHT), blur: this.prog(FS_BLUR), final: this.prog(FS_FINAL), dofprep: this.prog(FS_DOFPREP), flare: this.prog(FS_FLARE), depth: this.prog(FS_DEPTH), comp: this.prog(FS_COMP), geo: this.prog(FS_GEO, VS_GEO), line: this.prog(FS_LINE, VS_LINE), acc: this.prog(FS_ACC, VS_GEO) };
    this.lvao = gl.createVertexArray(); this.lvbo = gl.createBuffer(); this.nLines = 0;
    this.vao = gl.createVertexArray(); this.vbo = gl.createBuffer(); this.ibo = gl.createBuffer(); this.nIdx = 0; this.hmax = 1;
    this.texShape = this.tex(); this.texFlow = this.tex();
    this.fbo = {};
  }
  prog(fs, vs = VS) {
    const gl = this.gl, mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, "p"); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    p.u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); p.u[info.name.replace("[0]", "")] = gl.getUniformLocation(p, info.name); }
    return p;
  }
  tex() { const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return t; }
  setShape(s) {
    const gl = this.gl, m = s.mesh; this.ver = (this.ver || 0) + 1;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); gl.bufferData(gl.ARRAY_BUFFER, m.verts, gl.STATIC_DRAW);
    const st = 16 * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, st, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, st, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, st, 28);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, st, 44);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, st, 48);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.nIdx = m.idx.length; this.nOpaque = m.nOpaque ?? m.idx.length; this.nTrans = m.nTrans || 0; this.hmax = m.hmax;
    this.setTextures(m.textures || []);
    // Konstruktionslinien (pro Segment eine Instanz)
    gl.bindVertexArray(this.lvao); gl.bindBuffer(gl.ARRAY_BUFFER, this.lvbo);
    gl.bufferData(gl.ARRAY_BUFFER, m.lines || new Float32Array(0), gl.STATIC_DRAW);
    for (let k = 0; k < 3; k++) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 3, gl.FLOAT, false, 36, k * 12); gl.vertexAttribDivisor(k, 1); }
    gl.bindVertexArray(null); this.nLines = (m.lines?.length || 0) / 9;
  }
  // Texturen der 3D-Modelle als Textur-Array (alle Ebenen gleich groß, mit Mipmaps)
  setTextures(list) {
    const gl = this.gl;
    if (this.texArr && this._texList && this._texList.length === list.length && list.every((t, i) => t === this._texList[i])) return;   // unverändert
    this._texList = list.slice();
    if (!this.texArr) this.texArr = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texArr);
    const n = Math.max(1, list.length), T = list.length > 12 ? 512 : 1024;
    if (!list.length) { gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); this.hasTex = 0; }
    else {
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, T, T, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const cv = document.createElement("canvas"); cv.width = cv.height = T; const cx = cv.getContext("2d");
      list.forEach((t, i) => { cx.clearRect(0, 0, T, T); cx.drawImage(t.cv, 0, 0, T, T);
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, T, T, 1, gl.RGBA, gl.UNSIGNED_BYTE, cv); });
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY); this.hasTex = 1;
    }
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, list.length ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
  }
  // Bildpuffer mit zwei Farbebenen + Tiefe für den 3D-Pass
  geoTarget(w, h) {
    const gl = this.gl; let f = this.fbo.geo;
    if (f && f.w === w && f.h === h) return f;
    if (f) { for (const b of [f.fb, f.gfb, f.tfb, f.afb, f.bfb]) gl.deleteFramebuffer(b); for (const t of [f.t0, f.t1, f.t2, f.t3, f.g0, f.g1, f.g2, f.g3, f.q0, f.q1, f.q2, f.q3, f.a0, f.a1, f.b0, f.b1, f.b2, f.b3]) gl.deleteTexture(t); for (const r of [f.rb, f.trb, f.brb]) gl.deleteRenderbuffer(r); }
    const mk = () => { const t = this.tex(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); return t; };
    const t0 = mk(), t1 = mk(), t2 = mk(), t3 = mk(), fb = gl.createFramebuffer(), rb = gl.createRenderbuffer();
    gl.bindTexture(gl.TEXTURE_2D, t3); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t0, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, t1, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, t2, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT3, gl.TEXTURE_2D, t3, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    // Glas: eigene Farbebenen, aber dieselbe Tiefe -> Glas hinter undurchsichtigen Teilen bleibt verdeckt
    const g0 = mk(), g1 = mk(), g2 = mk(), g3 = mk(), gfb = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, g3); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gfb);
    [g0, g1, g2, g3].forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    // transparente Objekte: eigene Farbebenen und eigene Tiefe (bekommt vorher die Tiefe der undurchsichtigen Teile)
    const q0 = mk(), q1 = mk(), q2 = mk(), q3 = mk(), tfb = gl.createFramebuffer(), trb = gl.createRenderbuffer();
    gl.bindTexture(gl.TEXTURE_2D, q3); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindRenderbuffer(gl.RENDERBUFFER, trb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, tfb);
    [q0, q1, q2, q3].forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, trb);
    const a0 = mk(), a1 = mk(), afb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, afb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, a0, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, a1, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, trb);
    // hintere Schicht transparenter Objekte (z. B. Rückwand der Vase): eigene Ebenen + Tiefe
    const b0 = mk(), b1 = mk(), b2 = mk(), b3 = mk(), bfb = gl.createFramebuffer(), brb = gl.createRenderbuffer();
    gl.bindTexture(gl.TEXTURE_2D, b3); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindRenderbuffer(gl.RENDERBUFFER, brb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, bfb);
    [b0, b1, b2, b3].forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, brb);
    return (this.fbo.geo = { fb, t0, t1, t2, t3, rb, w, h, gfb, g0, g1, g2, g3, tfb, q0, q1, q2, q3, trb, afb, a0, a1, bfb, b0, b1, b2, b3, brb });
  }
  drawGeo(look, phase, W0, H0) {
    // 3D-Durchgang in höherer Auflösung (Kantenglättung durch Überabtastung)
    const ss = this.superSample || 1.5, W = Math.round(W0 * ss), H = Math.round(H0 * ss);
    const gl = this.gl, g = this.geoTarget(W, H), p = this.progs.geo, T = phase * Math.PI * 2;
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.fb); gl.viewport(0, 0, W, H);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3]);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.hasGlass = false; this.hasTrans = false;
    if (this.nIdx) {
      gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
      gl.useProgram(p);
      gl.uniformMatrix4fv(p.u.uProj, false, perspective(2 * Math.atan(1 / 4), W / H, 0.5, 20));
      const r = look.rot || {};
      gl.uniform1f(p.u.uPhase, phase); gl.uniform1f(p.u.uLineW, ss); gl.uniform1f(p.u.uTrans, 0); gl.uniform1f(p.u.uPeel, 0);
      gl.uniform1f(p.u.uStroke, look.uStroke || .4); gl.uniform1f(p.u.uBVar, look.uBVar ?? .6);
      if (!this.texArr) this.setTextures([]);
      gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texArr); gl.uniform1i(p.u.uTex, 5); gl.uniform1f(p.u.uHasTex, this.hasTex || 0);
      gl.uniform1f(p.u.uLineU, 0); gl.uniform1f(p.u.uLineV, 0);   // Linien kommen als eigene Geometrie (siehe unten)
      gl.uniform1f(p.u.uRotY, (r.sway || 0) * Math.PI / 180 * Math.sin(T) + (r.spin || 0) * T);
      gl.uniform1f(p.u.uRotX, (r.tilt || 0) * Math.PI / 180 * Math.sin(T + 1.3));
      gl.uniform1f(p.u.uIndiv, (r.indiv || 0) * Math.PI / 180);
      gl.uniform1f(p.u.uBreathZ, (look.uBreath || 0) * .12 * Math.sin(T));
      this._rot = { uRotY: (r.sway || 0) * Math.PI / 180 * Math.sin(T) + (r.spin || 0) * T, uRotX: (r.tilt || 0) * Math.PI / 180 * Math.sin(T + 1.3),
        uIndiv: (r.indiv || 0) * Math.PI / 180, uBreathZ: (look.uBreath || 0) * .12 * Math.sin(T),
        uFloatY: (look.uFloat || 0) * .036 * Math.sin(T + .6),
        // Kamera-Parallaxe für die Umgebung: folgt ausschließlich der Bewegung des Objekts (Schwenken, Kippen, Schweben)
        cam: [-((r.sway || 0) * Math.PI / 180 * Math.sin(T)) / .25, ((r.tilt || 0) * Math.PI / 180 * Math.sin(T + 1.3)) / .25 * .5 - (look.uFloat || 0) * Math.sin(T + .6) * .5] };
      gl.uniform1f(p.u.uFloatY, this._rot.uFloatY);
      const nOp = this.nOpaque ?? this.nIdx;
      gl.bindVertexArray(this.vao); if (nOp) gl.drawElements(gl.TRIANGLES, nOp, gl.UNSIGNED_INT, 0); gl.bindVertexArray(null);
      if (this.nLines && look.uLines > 0) {
        // Linien nur in den Alpha-Kanal der 2. Ebene, Maximum statt Überdecken
        const q = this.progs.line; gl.useProgram(q);
        gl.uniformMatrix4fv(q.u.uProj, false, perspective(2 * Math.atan(1 / 4), W / H, 0.5, 20));
        for (const k of ["uRotX", "uRotY", "uIndiv", "uBreathZ", "uFloatY"]) gl.uniform1f(q.u[k], this._rot[k]);
        gl.uniform1f(q.u.uPhase, phase); gl.uniform1f(q.u.uLineW, ss); gl.uniform2f(q.u.uView, W / 2, H / 2);
        gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]); gl.colorMask(false, false, false, true);
        gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.depthMask(false);
        gl.bindVertexArray(this.lvao);
        // verdeckte Teile (Rückseite) zart, sichtbare voll – wie eine Konstruktionszeichnung
        gl.disable(gl.DEPTH_TEST); gl.uniform1f(q.u.uLineK, .3);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.nLines);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.uniform1f(q.u.uLineK, 1);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.nLines);
        gl.bindVertexArray(null); gl.depthFunc(gl.LESS); gl.depthMask(true);
        gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND); gl.colorMask(true, true, true, true);
      }
      // transparente Objekte: Tiefe der undurchsichtigen Teile übernehmen, dann eigene Schicht zeichnen
      const nTr = this.nTrans || 0;
      this.hasTrans = nTr > 0;
      if (this.hasTrans) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, g.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, g.tfb);
        gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
        // Messung: alle transparenten Flächen (vorne + hinten), verdeckt nur durch undurchsichtige Teile
        const q = this.progs.acc; gl.useProgram(q);
        gl.uniformMatrix4fv(q.u.uProj, false, perspective(2 * Math.atan(1 / 4), W / H, 0.5, 20));
        for (const k of ["uRotX", "uRotY", "uIndiv", "uBreathZ", "uFloatY"]) gl.uniform1f(q.u[k], this._rot[k]);
        gl.uniform1f(q.u.uPhase, phase);
        gl.bindFramebuffer(gl.FRAMEBUFFER, g.afb);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(false); gl.enable(gl.BLEND); gl.bindVertexArray(this.vao);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]); gl.uniform1f(q.u.uMode, 0); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE);
        gl.drawElements(gl.TRIANGLES, nTr, gl.UNSIGNED_INT, nOp * 4);
        gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]); gl.uniform1f(q.u.uMode, 1); gl.blendEquation(gl.MAX);
        gl.drawElements(gl.TRIANGLES, nTr, gl.UNSIGNED_INT, nOp * 4);
        gl.bindVertexArray(null); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ZERO); gl.disable(gl.BLEND); gl.depthMask(true);
        gl.bindFramebuffer(gl.FRAMEBUFFER, g.tfb);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3]);
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(p); gl.uniform1f(p.u.uTrans, 1); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true);
        gl.bindVertexArray(this.vao); gl.drawElements(gl.TRIANGLES, nTr, gl.UNSIGNED_INT, nOp * 4); gl.bindVertexArray(null);
        // hintere Schicht: nur die hinterste sichtbare transparente Fläche (Rückwand), aus der Schichtmessung bekannt
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, g.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, g.bfb);
        gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
        gl.bindFramebuffer(gl.FRAMEBUFFER, g.bfb);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3]);
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, g.a1); gl.uniform1i(p.u.uAMt, 6);
        gl.uniform1f(p.u.uPeel, 1); gl.uniform2f(p.u.uGeoRes, W, H);
        gl.bindVertexArray(this.vao); gl.drawElements(gl.TRIANGLES, nTr, gl.UNSIGNED_INT, nOp * 4); gl.bindVertexArray(null);
        gl.uniform1f(p.u.uPeel, 0); gl.uniform1f(p.u.uTrans, 0);
      }
      // Glas in eigenen Puffer (teilt die Tiefe mit den undurchsichtigen Teilen)
      gl.bindFramebuffer(gl.FRAMEBUFFER, g.gfb);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3]);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      this.hasGlass = this.nIdx - nOp - nTr > 0;
      if (this.hasGlass) {
        gl.useProgram(p); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true);
        gl.bindVertexArray(this.vao); gl.drawElements(gl.TRIANGLES, this.nIdx - nOp - nTr, gl.UNSIGNED_INT, (nOp + nTr) * 4); gl.bindVertexArray(null);
      }
      gl.disable(gl.DEPTH_TEST);
    }
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    return g;
  }
  target(name, w, h) {
    const gl = this.gl; let f = this.fbo[name];
    if (f && f.w === w && f.h === h) return f;
    if (f) { gl.deleteFramebuffer(f.fb); gl.deleteTexture(f.tex); }
    const tex = this.tex(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return (this.fbo[name] = { fb, tex, w, h });
  }
  pass(p, out, w, h, setU) {
    const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.fb : null); gl.viewport(0, 0, w, h);
    gl.useProgram(p); setU(p.u); gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  bindTex(unit, tex, loc) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(loc, unit); }
  // look: Farben (als [r,g,b] 0..1) und Regler; phase 0..1 innerhalb des Loops
  render(look, phase) {
    const gl = this.gl, W = this.canvas.width, H = this.canvas.height;
    // Malschicht in höherer Auflösung (wie der 3D-Durchgang) -> beim Verkleinern geglättet, kein Pixelflimmern
    const ss = this.superSample || 1.5, SW = Math.round(W * ss), SH = Math.round(H * ss);
    const scene = this.target("scene", SW, SH), bw = Math.max(1, W >> 2), bh = Math.max(1, H >> 2);
    const b1 = this.target("b1", bw, bh), b2 = this.target("b2", bw, bh);
    const geo = this.drawGeo(look, phase, W, H);
    const setScene = (u, t0, t1, t2, t3, layer) => {
      this.bindTex(0, t0, u.uShape); this.bindTex(1, t1, u.uFlow); this.bindTex(2, t2, u.uCol); this.bindTex(3, t3, u.uObj);
      gl.uniform2f(u.uRes, SW, SH); gl.uniform1f(u.uPhase, phase); gl.uniform1f(u.uLayer, layer);
      gl.uniform3fv(u.uRampA, look.rampA.flat()); gl.uniform3fv(u.uRampB, look.rampB.flat());
      for (const k of ["uRim", "uBg1", "uBg2", "uSmudge", "uBase"]) gl.uniform3fv(u[k], look[k]);
      gl.uniform4fv(u.uVq, look.uVq || [.33, .55, .78, .95]);   // kalibriert: Anteile je Stufe wie in der Referenz
      for (const k of ["uFlowAmt", "uFlowScale", "uPulse", "uStroke", "uChaos", "uBands", "uLightAng", "uLightWander", "uPlastic", "uGloss", "uRimAmt", "uParticles", "uGlowBg", "uSat", "uBreath", "uFloat", "uSpin", "uGlowPulse", "uBgStrokes", "uEdge", "uAccent", "uLines", "uDyn"])
        gl.uniform1f(u[k], look[k]);
      gl.uniform1f(u.uTSeed, look.uTSeed || 0); gl.uniform1f(u.uTVar, look.uTVar ?? .6);
    };
    // undurchsichtige Szene (Ebenen-Modus aus)
    this.pass(this.progs.scene, scene, SW, SH, (u) => setScene(u, geo.t0, geo.t1, geo.t2, geo.t3, 0));
    const tl = this.target("tlayer", SW, SH);
    if (this.hasTrans) this.pass(this.progs.scene, tl, SW, SH, (u) => setScene(u, geo.q0, geo.q1, geo.q2, geo.q3, 1));
    const tlb = this.target("tlayerB", SW, SH);
    if (this.hasTrans) this.pass(this.progs.scene, tlb, SW, SH, (u) => setScene(u, geo.b0, geo.b1, geo.b2, geo.b3, 1));
    const comp = this.target("comp", W, H);
    this.pass(this.progs.comp, comp, W, H, (u) => {
      this.bindTex(0, scene.tex, u.uScene); this.bindTex(1, geo.g0, u.uGN); this.bindTex(2, geo.g1, u.uGF); this.bindTex(3, geo.g2, u.uGC);
      this.bindTex(4, geo.g3, u.uGO); this.bindTex(5, geo.t1, u.uLn); this.bindTex(6, tl.tex, u.uTL); this.bindTex(10, tlb.tex, u.uTLB); gl.uniform1f(u.uHasTrans, this.hasTrans ? 1 : 0);
      this.bindTex(7, geo.a0, u.uAC); this.bindTex(8, geo.a1, u.uAM); this.bindTex(9, geo.q0, u.uTN); this.bindTex(11, geo.b0, u.uTNB); gl.uniform1f(u.uExit, look.uExit ?? .5);
      gl.uniform2f(u.uRes, W, H); gl.uniform1f(u.uPhase, phase); gl.uniform1f(u.uHasGlass, this.hasGlass ? 1 : 0);
      gl.uniform3fv(u.uRampA, look.rampA.flat()); gl.uniform3fv(u.uRampB, look.rampB.flat());
      for (const k of ["uRim", "uBase"]) gl.uniform3fv(u[k], look[k]);
      for (const k of ["uFlowAmt", "uFlowScale", "uPulse", "uStroke", "uChaos", "uLightAng", "uLightWander", "uGloss", "uSpin", "uBreath", "uFloat", "uLines", "uDyn", "uRefr", "uDisp", "uClear"])
        gl.uniform1f(u[k], look[k] ?? 0);
      gl.uniform1f(u.uSpec, look.uSpec ?? .5);
    });
    this.pass(this.progs.bright, b1, bw, bh, (u) => { this.bindTex(0, comp.tex, u.uTex); gl.uniform1f(u.uThresh, .74); });
    for (let i = 0; i < 3; i++) {
      this.pass(this.progs.blur, b2, bw, bh, (u) => { this.bindTex(0, b1.tex, u.uTex); gl.uniform2f(u.uDir, (1 + i) / bw, 0); });
      this.pass(this.progs.blur, b1, bw, bh, (u) => { this.bindTex(0, b2.tex, u.uTex); gl.uniform2f(u.uDir, 0, (1 + i) / bh); });
    }
    // zweites, weiteres Glühen (1/16 Auflösung) für den weichen Schein um die Formen
    const cw = Math.max(1, W >> 4), ch = Math.max(1, H >> 4);
    const c1 = this.target("c1", cw, ch), c2 = this.target("c2", cw, ch);
    this.pass(this.progs.blur, c1, cw, ch, (u) => { this.bindTex(0, b1.tex, u.uTex); gl.uniform2f(u.uDir, 1 / cw, 0); });
    for (let i = 0; i < 3; i++) {
      this.pass(this.progs.blur, c2, cw, ch, (u) => { this.bindTex(0, c1.tex, u.uTex); gl.uniform2f(u.uDir, (1 + i) / cw, 0); });
      this.pass(this.progs.blur, c1, cw, ch, (u) => { this.bindTex(0, c2.tex, u.uTex); gl.uniform2f(u.uDir, 0, (1 + i) / ch); });
    }
    // ---- Inszenierung (alles in niedriger Auflösung -> schnell; Unschärfe entsteht dabei fast umsonst)
    const blurIt = (a, b, w, h, n, k = 1) => { for (let i = 0; i < n; i++) {
      this.pass(this.progs.blur, b, w, h, (u) => { this.bindTex(0, a.tex, u.uTex); gl.uniform2f(u.uDir, (1 + i) * k / w, 0); });
      this.pass(this.progs.blur, a, w, h, (u) => { this.bindTex(0, b.tex, u.uTex); gl.uniform2f(u.uDir, 0, (1 + i) * k / h); }); } };
    const black = this.target("black", 1, 1);
    if (!this.blackInit) { gl.bindFramebuffer(gl.FRAMEBUFFER, black.fb); gl.viewport(0, 0, 1, 1); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); this.blackInit = true; }
    const dofAmt = look.uDof ?? 0, depthAmt = look.uDepth ?? 0, ambAmt = look.uAmb ?? 0, flareAmt = look.uFlare ?? 0;
    // Farben des Objekts, weit verteilt (Umgebungslicht + Farben der Tiefen-Striche)
    const sw = Math.max(1, W >> 4), sh = Math.max(1, H >> 4), s1 = this.target("s1", sw, sh), s2 = this.target("s2", sw, sh);
    const needSpill = ambAmt > .001 || depthAmt > .001;
    if (needSpill) {
      this.pass(this.progs.dofprep, s1, sw, sh, (u) => { this.bindTex(0, comp.tex, u.uTex); gl.uniform2f(u.uSrc, 5 / W, 5 / H); gl.uniform1f(u.uMode, 1); });
      blurIt(s1, s2, sw, sh, 4, 1.4);
    }
    // unscharfer Hintergrund (ohne Objekt)
    const d1 = this.target("d1", bw, bh), d2 = this.target("d2", bw, bh);
    if (dofAmt > .001) {
      this.pass(this.progs.dofprep, d1, bw, bh, (u) => { this.bindTex(0, comp.tex, u.uTex); gl.uniform2f(u.uSrc, 1.3 / W, 1.3 / H); gl.uniform1f(u.uMode, 0); });
      blurIt(d1, d2, bw, bh, 2 + Math.round(dofAmt * 2));
    }
    // Pinselstriche in mehreren Tiefen: je weiter weg (oder je näher vor dem Objekt), desto unschärfer.
    // fern: vollflächig, 1/8 Auflösung, stärkste Unschärfe · mitte: dicht · nah (knapp hinter dem Objekt): fast scharf · vorne: sehr unscharf
    const ew = Math.max(1, W >> 3), eh = Math.max(1, H >> 3);
    const F1 = this.target("F1", ew, eh), F2 = this.target("F2", ew, eh);
    const hw = Math.max(1, W >> 1), hh = Math.max(1, H >> 1);
    const M1 = this.target("M1", bw, bh), M2 = this.target("M2", bw, bh), g1 = this.target("g1", hw, hh), g2 = this.target("g2", hw, hh);
    const fw = Math.max(1, W >> 2), fh = Math.max(1, H >> 2), f1 = this.target("f1", fw, fh), f2 = this.target("f2", fw, fh);
    if (depthAmt > .001) {
      const dep = (out, w, h, o) => this.pass(this.progs.depth, out, w, h, (u) => {
        this.bindTex(0, s1.tex, u.uSpill); gl.uniform2f(u.uRes, w, h); gl.uniform1f(u.uPhase, phase); gl.uniform1f(u.uSeed, (look.uDSeed ?? 3) + o.seed);
        gl.uniform1f(u.uFg, o.fg || 0); gl.uniform1f(u.uScale, o.scale); gl.uniform1f(u.uPres, o.pres); gl.uniform1f(u.uDrift, o.drift);
        gl.uniform1f(u.uAir, o.air); gl.uniform1f(u.uFill, o.fill || 0); gl.uniform1f(u.uOpa, o.opa); gl.uniform1f(u.uSub, o.sub); gl.uniform1f(u.uLen, o.len || 1);
        gl.uniform2f(u.uDark, o.dark[0], o.dark[1]); const cam = this._rot?.cam || [0, 0]; gl.uniform2f(u.uCam, cam[0], cam[1]);
        gl.uniform3fv(u.uRampA, look.rampA.flat()); gl.uniform3fv(u.uRampB, look.rampB.flat()); gl.uniform3fv(u.uRim, look.uRim); gl.uniform3fv(u.uBg1, look.uBg1); });
      const D = dofAmt;
      // große Striche, wenige Schichten; Unschärfe klar abgestuft (fern sehr weich … nah fast scharf … vorne extrem weich)
      dep(F1, ew, eh, { seed: 0, scale: 1.3, pres: .85, drift: .005, air: .4, fill: 1, opa: .8, sub: 2, len: 1.1, dark: [.5, .8] });
      blurIt(F1, F2, ew, eh, 2 + Math.round(D * 3), 1.6);
      dep(M1, bw, bh, { seed: 11, scale: 1.9, pres: .65, drift: .012, air: .22, opa: .85, sub: 1, len: 1., dark: [.6, .95] });
      blurIt(M1, M2, bw, bh, 1 + Math.round(D * 2), 1.3);
      dep(g1, hw, hh, { seed: 23, scale: 2.6, pres: .4, drift: .022, air: .08, opa: .95, sub: 1, len: .9, dark: [.7, 1.05] });
      if (D > .4) blurIt(g1, g2, hw, hh, 1, .8);
      dep(f1, fw, fh, { seed: 0, fg: 1, scale: 1.3, pres: .55, drift: -.045, air: 0, opa: .85, sub: 1, len: 1.2, dark: [.45, .75] });
      blurIt(f1, f2, fw, fh, 2 + Math.round(D * 3), 1.7);
    }
    // Lensflare aus den hellsten Glanzstellen
    const l1 = this.target("l1", bw, bh), l2 = this.target("l2", bw, bh);
    if (flareAmt > .001) {
      // Quelle erst weich zeichnen -> Geisterbilder werden runde, weiche Lichtflecken statt Kopien der Strichform
      this.pass(this.progs.bright, l2, bw, bh, (u) => { this.bindTex(0, comp.tex, u.uTex); gl.uniform1f(u.uThresh, .82); });
      blurIt(l2, l1, bw, bh, 2, 1.);
      this.pass(this.progs.flare, l1, bw, bh, (u) => { this.bindTex(0, l2.tex, u.uTex); gl.uniform2f(u.uRes, bw, bh);
        gl.uniform3fv(u.uTintA, look.uRim); gl.uniform3fv(u.uTintB, look.rampA[3]); });
      blurIt(l1, l2, bw, bh, 1);
    }
    this.pass(this.progs.final, null, W, H, (u) => {
      this.bindTex(0, comp.tex, u.uScene); this.bindTex(1, b1.tex, u.uBloom); this.bindTex(2, c1.tex, u.uBloom2);
      this.bindTex(3, dofAmt > .001 ? d1.tex : black.tex, u.uDofT); this.bindTex(4, needSpill ? s1.tex : black.tex, u.uSpillT);
      this.bindTex(5, depthAmt > .001 ? g1.tex : black.tex, u.uBgS); this.bindTex(8, depthAmt > .001 ? M1.tex : black.tex, u.uBgM); this.bindTex(9, depthAmt > .001 ? F1.tex : black.tex, u.uBgF); this.bindTex(6, depthAmt > .001 ? f1.tex : black.tex, u.uFgS);
      this.bindTex(7, flareAmt > .001 ? l1.tex : black.tex, u.uFlareT);
      gl.uniform1f(u.uBloomAmt, look.uBloom); gl.uniform1f(u.uPhase, phase); gl.uniform2f(u.uRes, W, H);
      gl.uniform1f(u.uDof, dofAmt); gl.uniform1f(u.uDepth, depthAmt); gl.uniform1f(u.uAmb, ambAmt); gl.uniform1f(u.uFlare, flareAmt);
    });
  }
}
