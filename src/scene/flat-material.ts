import { MeshLambertMaterial, type IUniform, type MeshLambertMaterialParameters } from 'three';

/**
 * A lit material with a `flat` amount: at 1 every fragment shows its base color
 * (material color x instance color) with no light, shadow or fog applied, so the
 * canvas pixel equals the palette value. Used for the QR ground in QR mode.
 */
export class FlattenableMaterial extends MeshLambertMaterial {
  private readonly flatUniform: IUniform<number> = { value: 0 };

  constructor(parameters?: MeshLambertMaterialParameters) {
    super({ ...parameters, fog: false });
    this.onBeforeCompile = (shader) => {
      shader.uniforms['uFlat'] = this.flatUniform;
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform float uFlat;\nvoid main() {')
        .replace(
          '#include <opaque_fragment>',
          '#include <opaque_fragment>\n\tgl_FragColor.rgb = mix( gl_FragColor.rgb, diffuseColor.rgb, uFlat );',
        );
    };
  }

  get flat(): number {
    return this.flatUniform.value;
  }

  set flat(value: number) {
    this.flatUniform.value = Math.min(1, Math.max(0, value));
  }

  override customProgramCacheKey(): string {
    return 'flattenable-lambert';
  }
}
