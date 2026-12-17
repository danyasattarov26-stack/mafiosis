import * as THREE from 'three';
const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 400);
renderer.setAnimationLoop(() => { renderer.setSize(innerWidth, innerHeight, false); renderer.render(scene, cam); });
