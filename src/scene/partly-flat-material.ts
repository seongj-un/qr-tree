import { MeshLambertMaterial, type IUniform, type MeshLambertMaterialParameters } from 'three';

export interface PartlyFlat {
  /** 0 is plain Lambert, 1 is the unlit color. */
  flatten: number;
  /** Brightness of the unlit color it is pulled toward. */
  albedo: number;
}

/**
 * Lambert, then pulled part of the way toward the unlit color (material x vertex x
 * instance color, times `albedo`), as in the design's `addLeafFlatten`. Cards that face
 * away from the sun (leaves facing the camera, grass blades) would otherwise turn dull;
 * the reel reads almost evenly lit, with the tone coming from the colors themselves.
 * Used for grass blades, fallen leaves and the tree's leaf cards.
 */
export class PartlyFlatMaterial extends MeshLambertMaterial {
  private readonly flattenUniform: IUniform<number>;
  private readonly albedoUniform: IUniform<number>;

  constructor(amount: PartlyFlat, parameters?: MeshLambertMaterialParameters) {
    super(parameters);
    this.flattenUniform = { value: amount.flatten };
    this.albedoUniform = { value: amount.albedo };
    this.onBeforeCompile = (shader) => {
      shader.uniforms['uPartFlatten'] = this.flattenUniform;
      shader.uniforms['uPartAlbedo'] = this.albedoUniform;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          'void main() {',
          'uniform float uPartFlatten;\nuniform float uPartAlbedo;\nvoid main() {',
        )
        .replace(
          '#include <opaque_fragment>',
          '#include <opaque_fragment>\n\tgl_FragColor.rgb = mix( gl_FragColor.rgb, diffuseColor.rgb * uPartAlbedo, uPartFlatten );',
        );
    };
  }

  get flatten(): number {
    return this.flattenUniform.value;
  }

  get albedo(): number {
    return this.albedoUniform.value;
  }

  override customProgramCacheKey(): string {
    return 'partly-flat-lambert';
  }
}
