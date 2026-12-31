/** Dessine des calques dans un canvas, avec WebGL 2. Seul endroit du module qui compose une image. */
import { AppError, type Canvas, type Transform } from "@realmaker/contracts";
import type { VideoSample } from "mediabunny";

type Size = Pick<Canvas, "width" | "height">;
export type Layer = { image: VideoSample | ImageBitmap; fit: Transform["fit"] };

const VERTEX = `#version 300 es
in vec2 corner;
uniform vec2 halfSize;
uniform mat3 toTexture;
out vec2 uv;
void main() {
  // corner : (0,0) en haut à gauche de l'image affichée, (1,1) en bas à droite.
  uv = (toTexture * vec3(corner, 1.0)).xy;
  gl_Position = vec4((corner * 2.0 - 1.0) * vec2(1.0, -1.0) * halfSize, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D image;
in vec2 uv;
out vec4 color;
void main() { color = texture(image, uv); }`;

/** Point de l'image affichée → point de l'image enregistrée, selon la rotation horaire. Matrices en colonnes. */
const ROTATIONS = {
  0: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  90: [0, -1, 0, 1, 0, 0, 0, 1, 1],
  180: [-1, 0, 0, 0, -1, 0, 1, 1, 1],
  270: [0, 1, 0, -1, 0, 0, 1, 0, 1],
} as const;

const isBitmap = (image: Layer["image"]): image is ImageBitmap => image instanceof ImageBitmap;

/** Demi-dimensions de l'image dans le cadre, 1 = tout le cadre. */
export function fitImage(image: Size, frame: Size, fit: Transform["fit"]): [number, number] {
  const x = frame.width / image.width;
  const y = frame.height / image.height;
  const scale = fit === "cover" ? Math.max(x, y) : Math.min(x, y);
  return [(image.width * scale) / frame.width, (image.height * scale) / frame.height];
}

export function parseColor(color: string): [number, number, number, number] {
  const channel = (at: number) => Number.parseInt(color.slice(at, at + 2) || "ff", 16) / 255;
  return [channel(1), channel(3), channel(5), channel(7)];
}

type Context = {
  gl: WebGL2RenderingContext;
  halfSize: WebGLUniformLocation | null;
  toTexture: WebGLUniformLocation | null;
};

function createContext(canvas: OffscreenCanvas): Context | null {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false });
  if (!gl || gl.isContextLost()) return null;
  const program = gl.createProgram();
  for (const [type, code] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return {
    gl,
    halfSize: gl.getUniformLocation(program, "halfSize"),
    toTexture: gl.getUniformLocation(program, "toTexture"),
  };
}

export class Compositor {
  #canvas: OffscreenCanvas;
  #context: Context | null = null;

  constructor(size: Size) {
    this.#canvas = new OffscreenCanvas(size.width, size.height);
  }

  /** Change après une perte de contexte : ne pas le conserver. */
  get canvas(): OffscreenCanvas {
    return this.#canvas;
  }

  get contextLost(): boolean {
    return this.#context?.gl.isContextLost() ?? true;
  }

  resize({ width, height }: Size): void {
    if (this.#canvas.width !== width) this.#canvas.width = width;
    if (this.#canvas.height !== height) this.#canvas.height = height;
  }

  draw(background: string, layers: readonly Layer[]): void {
    // Un contexte perdu n'affiche rien et ne le signale pas : refaire l'image dans un contexte neuf.
    for (let attempt = 0; attempt < 3; attempt++) {
      if (this.contextLost) this.#recreate();
      if (this.#context) this.#draw(this.#context, background, layers);
      if (!this.contextLost) return;
    }
    throw new AppError("INTERNAL", "WebGL 2 indisponible");
  }

  #recreate(): void {
    if (this.#context) this.#canvas = new OffscreenCanvas(this.#canvas.width, this.#canvas.height);
    this.#context = createContext(this.#canvas);
  }

  #draw({ gl, halfSize, toTexture }: Context, background: string, layers: readonly Layer[]): void {
    const { width, height } = this.#canvas;
    const [red, green, blue, alpha] = parseColor(background);
    gl.viewport(0, 0, width, height);
    gl.clearColor(red * alpha, green * alpha, blue * alpha, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const { image, fit } of layers) {
      const size = isBitmap(image) ? image : { width: image.displayWidth, height: image.displayHeight };
      const [halfX, halfY] = fitImage(size, this.#canvas, fit);
      upload(gl, image);
      // Réduire de plus de moitié sans mipmaps ferait scintiller les détails.
      const reduced = halfX * width < size.width / 2;
      if (reduced) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, reduced ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.uniform2f(halfSize, halfX, halfY);
      gl.uniformMatrix3fv(toTexture, false, textureMatrix(image));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  dispose(): void {
    // Sans cela, le contexte vit jusqu'au passage du ramasse-miettes, et leur nombre est limité.
    this.#context?.gl.getExtension("WEBGL_lose_context")?.loseContext();
    this.#context = null;
    this.#canvas.width = 0;
    this.#canvas.height = 0;
  }
}

/** Le navigateur convertit la vidéo (matrice, plage limitée, HDR) vers sRGB au moment de la copie. */
function upload(gl: WebGL2RenderingContext, image: Layer["image"]): void {
  if (isBitmap(image)) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    return;
  }
  const frame = image.toVideoFrame();
  try {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);
  } finally {
    frame.close();
  }
}

function textureMatrix(image: Layer["image"]): Float32Array {
  if (isBitmap(image)) return new Float32Array(ROTATIONS[0]);
  const matrix = new Float32Array(ROTATIONS[image.rotation]);
  if (image.flip) {
    // Le miroir s'applique après la rotation : u devient 1 - u avant la recherche dans l'image.
    for (let row = 0; row < 3; row++) {
      const u = matrix[row] ?? 0;
      matrix[row + 6] = (matrix[row + 6] ?? 0) + u;
      matrix[row] = -u;
    }
  }
  return matrix;
}
