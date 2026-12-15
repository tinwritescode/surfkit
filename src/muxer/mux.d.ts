declare module "mux.js/lib/mp4/transmuxer.js" {
  export interface MuxSegment {
    readonly type: "video" | "audio" | "combined";
    readonly initSegment?: Uint8Array;
    readonly data?: Uint8Array;
  }

  export class Transmuxer {
    constructor(options?: { keepOriginalTimestamps?: boolean; remux?: boolean });
    on(event: "data", cb: (segment: MuxSegment) => void): void;
    push(bytes: Uint8Array): void;
    flush(): void;
  }

  const mp4: { readonly Transmuxer: typeof Transmuxer };
  export default mp4;
}
