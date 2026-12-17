import * as THREE from 'three';

/** a camera-attached quad that darkens the edges of view when moving fast */
export class Vignette {
  mesh: THREE.Mesh;
  enabled = true;
  private mat: THREE.ShaderMaterial;
  constructor(camera: THREE.Camera) {
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false,
      uniforms: { k: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform float k; varying vec2 vUv; void main(){ float d = length(vUv - 0.5) * 2.0; float a = smoothstep(0.85 - 0.45 * k, 1.25 - 0.3 * k, d) * k; gl_FragColor = vec4(0.0,0.0,0.0,a); }',
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), this.mat);
    this.mesh.position.z = -0.3;
    this.mesh.renderOrder = 999;
    this.mesh.frustumCulled = false;
    camera.add(this.mesh);
  }
  update(speed: number) {
    const k = this.enabled ? Math.min(1, Math.max(0, (speed - 4) / 4)) : 0;
    this.mat.uniforms.k.value += (k - this.mat.uniforms.k.value) * 0.2;
    this.mesh.visible = this.mat.uniforms.k.value > 0.01;
  }
}
