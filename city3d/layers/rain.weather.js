/* Shared with mat.js and the sky. Amount, light from a flash, its direction east and south. */
export const uRain = { value: new Float32Array(4) };

// Only paving and land need the small hollows. The ground shader also draws the sea.
export function wet(key) {
  const floor = key === 'city3d-ground' || key === 'roads-near' || key === 'rail';
  return `
  if (uRain.x > 0.) {
    float up_ = clamp(vWorldN.y, 0., 1.);
    float film_ = uRain.x * (.17 + .83 * up_ * up_)${key === 'city3d-ground' ? ' * (1. - gWet)' : ''};
    diffuseColor.rgb *= 1. - .35 * film_;
    roughnessFactor *= 1. - .54 * film_;
    ${floor ? `
    float px_ = length(fwidth(vWorld.xz));
    float level_ = smoothstep(.996, .9998, up_) * (1. - smoothstep(.06, .36, px_));
    ${key === 'rail' ? 'level_ *= float(abs(vK - 2.) < .5 || abs(vK - 5.) < .5);' : ''}
    if (level_ * film_ > .01) {
      vec2 p_ = vWorld.xz;
      float relief_ = .69 * vnoise(p_ * .46) + .22 * vnoise(p_ * 1.4) + .09 * vnoise(p_ * 5.);
      float fill_ = .18 + .16 * uRain.x, edge_ = .024 + px_ * .65;
      float pool_ = (1. - smoothstep(fill_ - edge_, fill_ + edge_, relief_)) * level_ * film_;
      normal = normalize(mix(normal, viewMatrix[1].xyz, .96 * pool_));
      roughnessFactor = mix(roughnessFactor, .095, pool_);
      diffuseColor.rgb *= 1. - .42 * pool_;
      emis *= 1. + pool_ * .8;
    }` : ''}
  }`;
}

// On both the dome and its reflection. A break in the lower, fast scud shows the brighter deck behind.
export const overcast = `
  if (uRain.x > 0.) {
    vec2 q = d.xz / (y + .18), wind = vec2(-.003, .0025) * uTime;
    vec3 n = texture2D(uNoise, q * .14 + wind).rgb;
    float scud = .64 * n.r + .36 * texture2D(uNoise, q * .31 + wind * 2.6 + .09 * n.gb).g;
    float thick = smoothstep(.27, .74, scud);
    vec3 cloud = hz * (1.02 - .58 * thick + .16 * pow(mu, 8.));
    vec3 grey = mix(hz, cloud, smoothstep(.015, .42, y));
  #ifdef ENV
    grey = mix(grey * (1.05 + uDark), uGround * .72, 1. - smoothstep(-.12, 0., d.y));
  #else
    float sheet = pow(max(0., dot(d.xz, uRain.zw)), 9.) * smoothstep(.0, .15, y);
    grey += vec3(.37, .44, .58) * uRain.y * sheet * (.42 + n.b);
  #endif
    col = mix(col, grey, uRain.x);
  }`;

// From above, the ground hides the dome. Look down on a broken layer through the same grey air.
export function cloudTops(T, uniforms) {
  const m = new T.ShaderMaterial({ uniforms, transparent: true, depthWrite: false,
    vertexShader: `varying vec3 v;
      void main() {
        v = vec3(position.x * 60000., 680. - cameraPosition.y, -position.y * 60000.);
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * v, 1.);
      }`,
    fragmentShader: `uniform sampler2D uNoise; uniform vec3 uHazeCol; uniform vec4 uRain; uniform float uTime;
      varying vec3 v;
      void main() {
        vec2 p = (cameraPosition.xz + v.xz - vec2(9., -7.) * uTime) / 17700.;
        vec3 mass = texture2D(uNoise, p).rgb;
        vec3 tuft = texture2D(uNoise, p * 4.7 + .16 * mass.rg).rgb;
        float k = smoothstep(.25, .76, mass.r * .64 + tuft.g * .22 + tuft.b * .14);
        float a = smoothstep(760., 2400., cameraPosition.y) * (1. - smoothstep(15000., 46000., length(v)));
        gl_FragColor = vec4(uHazeCol * (.87 + .84 * k), a * (.06 + .62 * smoothstep(.35, .9, k)) * uRain.x);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const o = new T.Mesh(new T.PlaneGeometry(2, 2), m); o.frustumCulled = o.visible = false; return o;
}
