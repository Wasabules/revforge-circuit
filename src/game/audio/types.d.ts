declare module '*/extend.js' {
  export class PopDetector {
    lift: boolean;
    block(left: Float32Array, right: Float32Array, frames: number): number;
  }
}
