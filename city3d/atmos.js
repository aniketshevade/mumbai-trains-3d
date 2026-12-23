/* The air between the eye and the city, the same in every material: haze that thins with height, glows towards the sun
   and carries the city's amber light at night. The sky dome ends in the same c3dHaze, so far things melt into it.
   c3dAir(colour, world position) -> colour. Owner: the sky layer. */
export const ATMOS = `
vec3 c3dHaze(vec3 dir) {
  float m = max(dot(dir, normalize(vec3(uSun.x, max(uSun.y, .02), uSun.z))), 0.0);
  vec3 h = mix(uHazeCol, uHazeSun, .55 * m * m * m + .45 * pow(m, 16.0));
  return h + uDark * vec3(.060, .030, .011) * exp(-abs(dir.y) * 14.0);
}
vec3 c3dAir(vec3 c, vec3 p) {
  vec3 v = p - cameraPosition; float d = length(v); vec3 dir = v / max(d, .001);
  float k = uHaze.y * v.y, a = exp(-max(cameraPosition.y, 0.0) * uHaze.y);
  float od = uHaze.x * a * d * (abs(k) > 1e-4 ? (1.0 - exp(-k)) / k : 1.0);
  od = pow(clamp(od, 0.0, 30.0), 1.4);                        // gentle near by, closing in far out
  float f = 1.0 - exp(-od);
  vec3 air = c3dHaze(dir) * mix(vec3(.62, .84, 1.22), vec3(1.0), f);   // thin air scatters blue
  return c * exp(-od) + air * f;
}`;
