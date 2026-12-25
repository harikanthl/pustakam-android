// The page, drawn plainly: the main() of bookmats.js reads its pictures some fifty times a pixel (fibres, ink creeping
// into them, type pressed through), which a 2017 Fire does five times a second. Same light, paper tone, stains, show-through,
// marks and dark pages; build.gradle.kts puts this in its place.
void main() {
#ifdef AIR
  bool front = gl_FrontFacing;
#else
  bool front = side < 0.5;
#endif
  vec2 puv = front ? vUv : vec2(1.0 - vUv.x, vUv.y);
  vec2 ouv = vec2(1.0 - puv.x, puv.y);
  vec2 pcm = vUv * pageSize;
#ifdef AIR
  if (texture2D(tBend, pcm * bendAt.xy + bendAt.zw).b < 0.5) discard;
#endif
  vec3 pg = (front ? texture2D(mapFront, puv, -0.6) : texture2D(mapBack, puv, -0.6)).rgb;
  vec4 ink = front ? texture2D(inkFront, puv) : texture2D(inkBack, puv);
  vec3 far = min(vec3(1.0), (front ? texture2D(mapBack, ouv, 2.5) : texture2D(mapFront, ouv, 2.5)).rgb / pagePaper);
  vec4 pulp = texture2D(paperFar, pcm / ${FAR_CM.toFixed(1)} + paperSeed);
  vec3 sheet = paperTint * leafTint * pulp.a;
  if (skinK.x > 0.5) sheet *= texture2D(paperSkin, pcm / ${FAR_CM.toFixed(1)} + paperSeed).rgb / skinMean;
  vec4 st = texture2D(tStain, vUv) * STAIN_FULL;
  if (st.r + st.g + st.b + st.a > 0.001) sheet *= folioStain(st.r, st.g, front ? st.b : st.a);
  vec3 col;
  if (skinK.w > 0.5) {
    col = mix(sheet, vec3(0.75, 0.5, 0.17), 1.0 - goldAt(pg / pagePaper).r);
    col = mix(col, max(turned(min(ink.rgb, vec3(1.0))), 0.6 * ink.rgb), ink.a);
  } else {
    col = pg * mix(vec3(1.0), mix(far, vec3(far.g), 0.35), showThrough);
    if (dusk > 0.0) {
      vec3 night = turned(min(vec3(1.0), pg / pagePaper));
      float dye = smoothstep(0.2, 0.38, dot(ink.rgb, vec3(0.2126, 0.7152, 0.0722)));
      night = mix(night, mix(turned(min(ink.rgb, vec3(1.0))), night + 0.17 * ink.rgb * ink.rgb, dye), ink.a);
      col = mix(col * mix(vec3(1.0), ink.rgb, ink.a), night, dusk);
    } else col *= mix(vec3(1.0), ink.rgb, ink.a);
    col *= sheet;
  }
  vec3 V;
  float open;
#ifdef AIR
  vec3 N = normalize(vN);
  vec3 n0 = front ? N : -N;
  float ch = chart + (front ? 0.0 : 1.0);
  float sd = vRest > 0.0 ? 0.0 : 1.0;
  float wr = front == (sd < 0.5) ? abs(vRest) : 0.0;
  vec3 E = wr > 0.98 ? restLight(sd, V, open) : airLight(ch, n0, n0);
  if (wr > 0.002 && wr <= 0.98) E = mix(E, restLight(sd, V, open), wr);
  vec3 c = col * folioAdapt(E) + E * sheet * pg * far * (0.6 * transmit * (1.0 - wr) * (1.0 - 0.96 * dusk));
#else
  vec3 c = col * folioAdapt(restLight(side, V, open));
#endif
  gl_FragColor = vec4(folioOut(c), 1.0);
}
