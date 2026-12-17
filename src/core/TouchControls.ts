import type { Camera } from './Camera';

export class TouchControls {
  private canvas: HTMLCanvasElement;
  private camera: Camera;
  private pointers = new Map<number, { x: number; y: number }>();
  private prevPinchDist: number | null = null;
  private lastTapTime = 0;

  constructor(
    canvas: HTMLCanvasElement,
    camera: Camera,
    onAudioFileDrop?: (file: File) => void,
  ) {
    this.canvas = canvas;
    this.camera = camera;
    this.bindEvents(onAudioFileDrop);
  }

  private bindEvents(onAudioFileDrop?: (file: File) => void): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      this.canvas.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.pointers.size === 1) {
        const now = performance.now();
        if (now - this.lastTapTime < 280) {
          this.camera.reset();
        }
        this.lastTapTime = now;
      } else if (this.pointers.size === 2) {
        this.prevPinchDist = this.getPinchDistance();
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;

      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.pointers.size === 1) {
        this.camera.orbit(-dx * 0.006, -dy * 0.006);
      } else if (this.pointers.size === 2) {
        const dist = this.getPinchDistance();
        if (this.prevPinchDist !== null && dist > 0) {
          const delta = (this.prevPinchDist - dist) * 0.005;
          this.camera.zoom(delta);
        }
        this.prevPinchDist = dist;
      }
    });

    const removePointer = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) {
        this.prevPinchDist = null;
      }
    };

    this.canvas.addEventListener('pointerup', removePointer);
    this.canvas.addEventListener('pointercancel', removePointer);

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.camera.zoom(e.deltaY * 0.0011);
      },
      { passive: false },
    );

    if (onAudioFileDrop) {
      window.addEventListener('dragover', (e) => e.preventDefault());
      window.addEventListener('drop', (e) => {
        e.preventDefault();
        const file = e.dataTransfer?.files?.[0];
        if (file && file.type.startsWith('audio/')) {
          onAudioFileDrop(file);
        }
      });
    }
  }

  private getPinchDistance(): number {
    const pts = Array.from(this.pointers.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }
}
