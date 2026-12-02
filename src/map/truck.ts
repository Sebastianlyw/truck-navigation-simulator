import * as THREE from 'three';
import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map } from 'maplibre-gl';
import { type Pose } from '../domain/route';
export function modelMatrix(pose: Pose): THREE.Matrix4 {
  const p = MercatorCoordinate.fromLngLat(pose.position, 0);
  const s = p.meterInMercatorCoordinateUnits();
  return new THREE.Matrix4()
    .makeTranslation(p.x, p.y, p.z)
    .multiply(new THREE.Matrix4().makeScale(s, -s, s))
    .multiply(new THREE.Matrix4().makeRotationZ((-pose.heading * Math.PI) / 180));
}
export class TruckLayer implements CustomLayerInterface {
  id = 'truck-3d';
  type = 'custom' as const;
  renderingMode = '3d' as const;
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private renderer?: THREE.WebGLRenderer;
  private truck = new THREE.Group();
  constructor(private pose: () => Pose) {
    const box = (w: number, l: number, h: number, x: number, y: number, z: number, color: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, l, h), new THREE.MeshLambertMaterial({ color }));
      mesh.position.set(x, y, z);
      this.truck.add(mesh);
      return mesh;
    };
    box(2.5, 13, 0.45, 0, 0, 0.9, 0x293e49);
    box(2.5, 9, 3, 0, -1.8, 2.7, 0xe9eee7);
    box(2.5, 3.2, 2.8, 0, 4.6, 2.1, 0xd5fa4a);
    box(2.3, 0.06, 1.05, 0, 6.23, 2.7, 0x18313d);
    box(2.56, 2.1, 0.9, 0, 4.9, 2.7, 0x23444d);
    box(2.5, 0.15, 0.3, 0, 6.3, 1, 0x9ba9ac);
    for (const x of [-0.9, 0.9]) box(0.4, 0.12, 0.25, x, 6.32, 1.6, 0xfff3c4);
    for (const y of [-5, -3.5, 4.8])
      for (const x of [-1.24, 1.24]) {
        const wheel = new THREE.Mesh(
          new THREE.CylinderGeometry(0.65, 0.65, 0.35, 12),
          new THREE.MeshLambertMaterial({ color: 0x10191d }),
        );
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(x, y, 0.65);
        this.truck.add(wheel);
      }
    const light = new THREE.DirectionalLight(0xffffff, 2.2);
    light.position.set(-40, 20, 60);
    this.scene.add(this.truck, new THREE.AmbientLight(0xffffff, 1.5), light);
  }
  onAdd(map: Map, gl: WebGL2RenderingContext) {
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
    this.renderer.autoClear = false;
  }
  render(_gl: WebGL2RenderingContext, input: CustomRenderMethodInput) {
    if (!this.renderer) return;
    this.camera.projectionMatrix.fromArray(input.defaultProjectionData.mainMatrix).multiply(modelMatrix(this.pose()));
    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
  }
  onRemove() {
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      }
    });
    this.renderer?.dispose();
    this.renderer = undefined;
  }
}
