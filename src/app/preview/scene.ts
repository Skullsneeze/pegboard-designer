import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { getPart } from '../../catalogue';
import { G, type Layout } from '../../engine';
import type { Mesh } from '../../threemf/geometry';
import {
  assemble,
  BOARD_THICKNESS,
  kindOf,
  POCKET_FLOOR,
  SPACER_LENGTH,
  WALL_Z,
  type Placement,
} from './assembly';

export type ColorName = 'standard' | 'mini' | 'edge' | 'mount' | 'hardware' | 'wall' | 'line';
export type Colors = Record<ColorName, string>;

const SLOT_WIDTH = 5;
const SLOT_HEIGHT = 15;

function colorOf(partId: string): ColorName {
  const { role, set } = getPart(partId);
  if (role.startsWith('mount-')) return 'mount';
  if (role === 'connector' || role.startsWith('spacer-')) return 'hardware';
  if (role !== 'field') return 'edge';
  return set === 'mini' ? 'mini' : 'standard';
}

/** A slightly different brightness per part, so seams show without drawing lines. */
const shade = ({ x, y }: Placement) => 0.84 + (0.16 * ((Math.abs(x * 7 + y * 13) / 20) % 5)) / 4;

function toGeometry({ vertices, triangles }: Mesh): THREE.BufferGeometry {
  // Separate corners per triangle give crisp, flat faces.
  const positions = new Float32Array(triangles.length * 9);
  triangles.forEach((tri, t) => tri.forEach((v, c) => positions.set(vertices[v]!, t * 9 + c * 3)));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** A plain stand-in for parts whose original file hasn't been added. */
function standIn(partId: string): THREE.BufferGeometry {
  const part = getPart(partId);
  switch (kindOf(part)) {
    case 'board': {
      const box = new THREE.BoxGeometry(part.wMm - 0.3, part.hMm - 0.3, BOARD_THICKNESS);
      return box.translate(0, 0, -BOARD_THICKNESS / 2);
    }
    case 'connector':
      // Just proud of the back, so it shows as a patch.
      return new THREE.BoxGeometry(20, 20, 0.2).translate(0, 0, -BOARD_THICKNESS);
    case 'spacer': {
      const length = SPACER_LENGTH + POCKET_FLOOR - BOARD_THICKNESS;
      const post = new THREE.CylinderGeometry(7, 7, length, 24).rotateX(Math.PI / 2);
      // Spacers are placed by their plugs; the post belongs behind the mount.
      const [x, y] =
        part.role === 'spacer-corner'
          ? [-G / 2, G / 2]
          : part.role === 'spacer-edge'
            ? [0, G / 2]
            : [0, 0];
      return post.translate(x!, y!, WALL_Z + length / 2);
    }
  }
}

function slotGeometry(): THREE.BufferGeometry {
  const r = SLOT_WIDTH / 2;
  const straight = SLOT_HEIGHT / 2 - r;
  const shape = new THREE.Shape();
  shape.absarc(0, straight, r, 0, Math.PI, false);
  shape.absarc(0, -straight, r, Math.PI, 2 * Math.PI, false);
  return new THREE.ShapeGeometry(shape, 8);
}

export class PreviewScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(35, 1, 10, 50_000);
  private readonly controls: OrbitControls;
  private readonly content = new THREE.Group();
  private readonly materials = new Map<ColorName, THREE.MeshStandardMaterial>();
  private readonly slotMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  private readonly lineMaterial = new THREE.LineBasicMaterial();
  private size = { width: 0, height: 0 };
  private frame = 0;

  /** Throws if the browser has no WebGL. */
  constructor(canvas: HTMLCanvasElement, colors: Colors) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.setColors(colors);

    // Lights travel with the camera, so front and back are both readable.
    const key = new THREE.DirectionalLight(0xffffff, 2);
    key.position.set(-0.6, 0.9, 1);
    this.camera.add(key);
    this.scene.add(this.camera, new THREE.AmbientLight(0xffffff, 1.3), this.content);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.addEventListener('change', () => this.requestRender());
  }

  setColors(colors: Colors) {
    for (const name of Object.keys(colors) as ColorName[]) {
      const material = this.materials.get(name);
      if (material) material.color.set(colors[name]);
      else
        this.materials.set(
          name,
          new THREE.MeshStandardMaterial({
            color: colors[name],
            roughness: 0.85,
            polygonOffset: true,
            polygonOffsetFactor: 1,
            polygonOffsetUnits: 1,
          }),
        );
    }
    this.slotMaterial.color.set(colors.line);
    this.lineMaterial.color.set(colors.line);
    this.requestRender();
  }

  /** Shows a layout, with the real model for each part in `meshes` (in scene orientation). */
  show(layout: Layout, meshes: ReadonlyMap<string, Mesh>) {
    this.clear();
    const { cols, rows } = layout.spec;
    const width = cols * G;
    const height = rows * G;

    const groups = new Map<string, Placement[]>();
    for (const p of assemble(layout)) groups.set(p.partId, [...(groups.get(p.partId) ?? []), p]);
    const matrix = new THREE.Matrix4();
    const tint = new THREE.Color();
    let allReal = true;
    for (const [partId, placements] of groups) {
      const mesh = meshes.get(partId);
      const geometry = mesh ? toGeometry(mesh) : standIn(partId);
      const instances = new THREE.InstancedMesh(
        geometry,
        this.materials.get(colorOf(partId))!,
        placements.length,
      );
      const outline =
        !mesh && placements[0]!.kind === 'board' ? new THREE.EdgesGeometry(geometry) : null;
      if (!mesh) allReal = false;
      placements.forEach((p, i) => {
        matrix.makeRotationZ((p.turns * Math.PI) / 2).setPosition(p.x, p.y, 0);
        instances.setMatrixAt(i, matrix);
        if (p.kind === 'board') instances.setColorAt(i, tint.setScalar(shade(p)));
        if (!outline) return;
        const lines = new THREE.LineSegments(outline, this.lineMaterial);
        lines.applyMatrix4(matrix);
        this.content.add(lines);
      });
      instances.computeBoundingSphere();
      this.content.add(instances);
    }
    if (!allReal) this.addSlots(layout, meshes);

    // Seen from the front only, so it never hides the back of the board.
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(width + 240, height + 240),
      this.materials.get('wall')!,
    );
    wall.position.set(width / 2, -height / 2, WALL_Z - 0.5);
    this.content.add(wall);

    if (this.size.width !== width || this.size.height !== height) {
      this.size = { width, height };
      this.look('front');
    }
    this.requestRender();
  }

  /** Accessory slots and screw holes, painted on stand-ins only. */
  private addSlots(layout: Layout, meshes: ReadonlyMap<string, Mesh>) {
    const { cols, rows, mounts } = layout.spec;
    const real = new Uint8Array(cols * rows);
    for (const p of layout.parts)
      if (meshes.has(p.partId))
        for (let y = p.y; y < p.y + p.h; y++) real.fill(1, y * cols + p.x, y * cols + p.x + p.w);
    const spots: [number, number][] = [];
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const here = real[y * cols + x];
        if (y > 0 && !here && !real[(y - 1) * cols + x]) spots.push([(x + 0.5) * G, -y * G]);
        if (x > 0 && !here && !real[y * cols + x - 1]) spots.push([x * G, -(y + 0.5) * G]);
      }
    const holes = mounts
      .filter((m) => !real[m.y * cols + m.x])
      .map((m): [number, number] => [(m.x + 0.5) * G, -(m.y + 0.5) * G]);

    const matrix = new THREE.Matrix4();
    const paint = (geometry: THREE.BufferGeometry, at: [number, number][]) => {
      const instances = new THREE.InstancedMesh(geometry, this.slotMaterial, at.length * 2);
      at.forEach(([x, y], i) => {
        instances.setMatrixAt(2 * i, matrix.makeTranslation(x, y, 0.1));
        instances.setMatrixAt(2 * i + 1, matrix.makeTranslation(x, y, -BOARD_THICKNESS - 0.2));
      });
      this.content.add(instances);
    };
    if (spots.length) paint(slotGeometry(), spots);
    if (holes.length) paint(new THREE.CircleGeometry(2.5, 20), holes);
  }

  look(from: 'front' | 'back' | 'angle') {
    const { width, height } = this.size;
    const centre = new THREE.Vector3(width / 2, -height / 2, WALL_Z / 2);
    const direction = {
      front: new THREE.Vector3(0, 0, 1),
      back: new THREE.Vector3(0, 0, -1),
      angle: new THREE.Vector3(0.75, 0.4, 1).normalize(),
    }[from];
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const fit = Math.max(height / 2 / half, width / 2 / (half * this.camera.aspect));
    this.camera.position.copy(centre).addScaledVector(direction, fit * 1.2 + 60);
    this.controls.target.copy(centre);
    this.controls.minDistance = 60;
    this.controls.maxDistance = fit * 5 + 500;
    this.controls.update();
    this.requestRender();
  }

  resize(width: number, height: number) {
    if (!width || !height) return;
    const first = this.camera.aspect === 1;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (first && this.size.width) this.look('front');
    this.requestRender();
  }

  private requestRender() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderer.render(this.scene, this.camera);
    });
  }

  private clear() {
    const geometries = new Set<THREE.BufferGeometry>();
    for (const object of this.content.children) {
      if (object instanceof THREE.InstancedMesh) object.dispose();
      if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments)
        geometries.add(object.geometry as THREE.BufferGeometry);
    }
    for (const geometry of geometries) geometry.dispose();
    this.content.clear();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.clear();
    this.controls.dispose();
    for (const material of this.materials.values()) material.dispose();
    this.slotMaterial.dispose();
    this.lineMaterial.dispose();
    this.renderer.dispose();
  }
}
