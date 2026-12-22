export interface AssetManifest {
  version: number;
  sprites: Record<string, string>;
  backdrops: Record<string, string>;
}

export class AssetStore {
  private images = new Map<string, HTMLImageElement>();
  public ready = false;
  public loadedCount = 0;
  public totalCount = 0;

  async load(): Promise<void> {
    try {
      const resp = await fetch('./assets/manifest.json');
      if (!resp.ok) {
        this.ready = true;
        return;
      }
      const manifest = (await resp.json()) as AssetManifest;
      const entries: [string, string][] = [
        ...Object.entries(manifest.sprites),
        ...Object.entries(manifest.backdrops),
      ];
      this.totalCount = entries.length;

      await Promise.all(
        entries.map(
          ([key, src]) =>
            new Promise<void>((resolve) => {
              const img = new Image();
              img.onload = () => {
                this.images.set(key, img);
                this.loadedCount += 1;
                resolve();
              };
              img.onerror = () => {
                resolve();
              };
              img.src = `./assets/${src}`;
            })
        )
      );
    } catch {
      // Headless or missing manifest: fall back cleanly
    } finally {
      this.ready = true;
    }
  }

  get(key: string): HTMLImageElement | undefined {
    return this.images.get(key);
  }

  drawSprite(
    ctx: CanvasRenderingContext2D,
    key: string,
    cx: number,
    cy: number,
    w: number,
    h: number,
    flipX = false,
    alpha = 1
  ): boolean {
    const img = this.images.get(key);
    if (!img || img.naturalWidth === 0) return false;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = alpha;
    ctx.translate(Math.round(cx), Math.round(cy));
    if (flipX) ctx.scale(-1, 1);
    ctx.drawImage(img, Math.round(-w / 2), Math.round(-h / 2), Math.round(w), Math.round(h));
    ctx.restore();
    return true;
  }
}
