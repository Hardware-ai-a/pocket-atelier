import { Application, Assets, Container, Graphics, Sprite, Text, Texture } from "pixi.js";
import { assetUrl } from "./api";
import type { PinPublic, PlayerPresence, PresenceState, RoomPublic } from "./types";

interface StudioOptions {
  host: HTMLElement;
  apiBase: string;
  onPinTap: (pin: PinPublic) => void;
}

const WALL_LEFT = 0xc9a27a;
const WALL_RIGHT = 0xb88868;
const FLOOR = 0x8b5a3c;
const DESK = 0x6d4330;

export class StudioScene {
  private app: Application | null = null;
  private world = new Container();
  private pinsLayer = new Container();
  private actors = new Container();
  private lighting = new Graphics();
  private sky = new Graphics();
  private pinSprites: Sprite[] = [];
  private progress = 0;
  private pins: PinPublic[] = [];
  private players: PlayerPresence[] = [];
  private you = "";
  private apiBase: string;
  private onPinTap: (pin: PinPublic) => void;
  private completedSessions = 0;
  private tick = 0;

  constructor(private readonly options: StudioOptions) {
    this.apiBase = options.apiBase;
    this.onPinTap = options.onPinTap;
  }

  async mount(): Promise<void> {
    const app = new Application();
    await app.init({
      resizeTo: this.options.host,
      background: "#1b2430",
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    });
    this.options.host.appendChild(app.canvas);
    this.app = app;
    app.stage.addChild(this.world);
    this.world.addChild(this.lighting, this.sky, this.pinsLayer, this.actors);
    app.ticker.add(() => {
      this.tick += 1;
      this.redraw();
    });
    this.redraw();
  }

  destroy(): void {
    this.app?.destroy(true, { children: true });
    this.app = null;
  }

  setApiBase(apiBase: string): void {
    this.apiBase = apiBase;
  }

  setYou(name: string): void {
    this.you = name;
  }

  setCompletedSessions(count: number): void {
    this.completedSessions = count;
  }

  setRoom(room: RoomPublic | null, serverNow: number): void {
    if (!room || room.status !== "focusing" || !room.startedAt || !room.durationSec) {
      this.progress = room?.status === "completed" ? 1 : 0;
      return;
    }
    const elapsed = Math.max(0, (serverNow - room.startedAt) / 1000);
    this.progress = Math.min(1, elapsed / room.durationSec);
  }

  setPlayers(players: PlayerPresence[]): void {
    this.players = players;
  }

  async setPins(pins: PinPublic[]): Promise<void> {
    this.pins = pins;
    await this.rebuildPins();
  }

  private async rebuildPins(): Promise<void> {
    for (const sprite of this.pinSprites) sprite.destroy();
    this.pinSprites = [];
    this.pinsLayer.removeChildren();
    for (const pin of this.pins) {
      try {
        const texture = await Assets.load<Texture>(assetUrl(this.apiBase, pin.imageUrl));
        const sprite = new Sprite(texture);
        sprite.eventMode = "static";
        sprite.cursor = "pointer";
        sprite.on("pointertap", () => this.onPinTap(pin));
        this.pinsLayer.addChild(sprite);
        this.pinSprites.push(sprite);
      } catch {
        const fallback = new Sprite(Texture.WHITE);
        fallback.tint = 0xf4e1c1;
        fallback.eventMode = "static";
        fallback.cursor = "pointer";
        fallback.on("pointertap", () => this.onPinTap(pin));
        this.pinsLayer.addChild(fallback);
        this.pinSprites.push(fallback);
      }
    }
  }

  private redraw(): void {
    if (!this.app) return;
    const w = this.app.renderer.width / this.app.renderer.resolution;
    const h = this.app.renderer.height / this.app.renderer.resolution;
    this.world.removeChildren();
    this.world.addChild(this.lighting, this.sky, this.pinsLayer, this.actors);
    this.lighting.clear();
    this.sky.clear();
    this.actors.removeChildren();

    const cx = w * 0.5;
    const cy = h * 0.62;
    const tileW = Math.min(w, h) * 0.085;
    const tileH = tileW * 0.5;

    this.drawFloor(cx, cy, tileW, tileH);
    this.drawWalls(cx, cy, tileW, tileH);
    this.drawWindow(cx, cy, tileW, tileH);
    this.drawPinboard(cx, cy, tileW, tileH);
    this.drawDesks(cx, cy, tileW, tileH);
    this.drawLight(cx, cy, tileW, tileH, w, h);
  }

  private iso(cx: number, cy: number, x: number, y: number, tileW: number, tileH: number) {
    return {
      x: cx + (x - y) * tileW,
      y: cy + (x + y) * tileH,
    };
  }

  private drawFloor(cx: number, cy: number, tileW: number, tileH: number): void {
    const g = this.lighting;
    const a = this.iso(cx, cy, -3.2, -3.2, tileW, tileH);
    const b = this.iso(cx, cy, 3.2, -3.2, tileW, tileH);
    const c = this.iso(cx, cy, 3.2, 3.2, tileW, tileH);
    const d = this.iso(cx, cy, -3.2, 3.2, tileW, tileH);
    g.poly([a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y]).fill(FLOOR);
    g.poly([a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y]).stroke({ width: 2, color: 0x5c3a28, alpha: 0.5 });
    for (let i = -3; i <= 3; i += 1) {
      const p1 = this.iso(cx, cy, i, -3.2, tileW, tileH);
      const p2 = this.iso(cx, cy, i, 3.2, tileW, tileH);
      const p3 = this.iso(cx, cy, -3.2, i, tileW, tileH);
      const p4 = this.iso(cx, cy, 3.2, i, tileW, tileH);
      g.moveTo(p1.x, p1.y).lineTo(p2.x, p2.y).stroke({ width: 1, color: 0x000000, alpha: 0.08 });
      g.moveTo(p3.x, p3.y).lineTo(p4.x, p4.y).stroke({ width: 1, color: 0x000000, alpha: 0.08 });
    }
  }

  private drawWalls(cx: number, cy: number, tileW: number, tileH: number): void {
    const g = this.lighting;
    const wallH = tileH * 5.2;
    const l1 = this.iso(cx, cy, -3.2, -3.2, tileW, tileH);
    const l2 = this.iso(cx, cy, -3.2, 3.2, tileW, tileH);
    g.poly([l1.x, l1.y, l2.x, l2.y, l2.x, l2.y - wallH, l1.x, l1.y - wallH]).fill(WALL_LEFT);
    const r1 = this.iso(cx, cy, -3.2, -3.2, tileW, tileH);
    const r2 = this.iso(cx, cy, 3.2, -3.2, tileW, tileH);
    g.poly([r1.x, r1.y, r2.x, r2.y, r2.x, r2.y - wallH, r1.x, r1.y - wallH]).fill(WALL_RIGHT);
  }

  private drawWindow(cx: number, cy: number, tileW: number, tileH: number): void {
    const wallH = tileH * 5.2;
    const p = this.iso(cx, cy, -3.2, -0.6, tileW, tileH);
    const q = this.iso(cx, cy, -3.2, 1.8, tileW, tileH);
    const top = wallH * 0.78;
    const bot = wallH * 0.28;
    const day = 1 - this.progress;
    const skyTop = mix(0x7ec8ff, 0x1b2a4a, this.progress);
    const skyBot = mix(0xffd39a, 0xf08a4b, this.progress * 0.7);
    this.sky.poly([p.x + 10, p.y - bot, q.x - 10, q.y - bot, q.x - 10, q.y - top, p.x + 10, p.y - top]).fill(skyBot);
    this.sky
      .poly([
        p.x + 10,
        p.y - top + (top - bot) * 0.45,
        q.x - 10,
        q.y - top + (top - bot) * 0.45,
        q.x - 10,
        q.y - top,
        p.x + 10,
        p.y - top,
      ])
      .fill({ color: skyTop, alpha: 0.9 });
    this.sky
      .poly([p.x + 10, p.y - bot, q.x - 10, q.y - bot, q.x - 10, q.y - top, p.x + 10, p.y - top])
      .stroke({ width: 4, color: 0xf3e6d0 });
    const sunY = p.y - top + (top - bot) * (0.25 + this.progress * 0.45);
    this.sky.circle((p.x + q.x) / 2, sunY, 10 + day * 4).fill(mix(0xfff1b0, 0xffc27a, this.progress));
  }

  private drawPinboard(cx: number, cy: number, tileW: number, tileH: number): void {
    const wallH = tileH * 5.2;
    const p = this.iso(cx, cy, -1.6, -3.2, tileW, tileH);
    const q = this.iso(cx, cy, 2.4, -3.2, tileW, tileH);
    const top = wallH * 0.82;
    const bot = wallH * 0.22;
    this.lighting
      .poly([p.x, p.y - bot, q.x, q.y - bot, q.x, q.y - top, p.x, p.y - top])
      .fill(0x6b4a32);
    this.lighting
      .poly([p.x, p.y - bot, q.x, q.y - bot, q.x, q.y - top, p.x, p.y - top])
      .stroke({ width: 3, color: 0x3f2a1d });

    const cols = 4;
    const rows = 3;
    this.pinSprites.forEach((sprite, index) => {
      const pin = this.pins[index];
      if (!pin) return;
      const slot = pin.slotIndex;
      const col = slot % cols;
      const row = Math.floor(slot / cols) % rows;
      const x = p.x + 16 + col * ((q.x - p.x - 28) / cols);
      const y = p.y - top + 14 + row * ((top - bot - 24) / rows);
      const tw = (q.x - p.x - 40) / cols;
      const th = (top - bot - 36) / rows;
      sprite.x = x;
      sprite.y = y;
      sprite.width = tw;
      sprite.height = th;
    });
  }

  private drawDesks(cx: number, cy: number, tileW: number, tileH: number): void {
    this.drawDesk(cx, cy, -1.3, 0.6, tileW, tileH);
    this.drawDesk(cx, cy, 1.1, 0.6, tileW, tileH);
    const left = this.players[0];
    const right = this.players[1];
    this.drawAvatar(cx, cy, -1.3, 0.15, tileW, tileH, left, 0x3d6b8c);
    this.drawAvatar(cx, cy, 1.1, 0.15, tileW, tileH, right, 0x8c4d6b);
    if (this.completedSessions > 0) {
      const mug = this.iso(cx, cy, -0.7, 0.9, tileW, tileH);
      this.actors.addChild(this.label("☕", mug.x, mug.y - 18));
    }
    if (this.completedSessions > 1) {
      const plant = this.iso(cx, cy, 1.7, 0.9, tileW, tileH);
      this.actors.addChild(this.label("🪴", plant.x, plant.y - 18));
    }
  }

  private drawDesk(
    cx: number,
    cy: number,
    x: number,
    y: number,
    tileW: number,
    tileH: number,
  ): void {
    const g = new Graphics();
    const a = this.iso(cx, cy, x - 0.7, y - 0.4, tileW, tileH);
    const b = this.iso(cx, cy, x + 0.7, y - 0.4, tileW, tileH);
    const c = this.iso(cx, cy, x + 0.7, y + 0.5, tileW, tileH);
    const d = this.iso(cx, cy, x - 0.7, y + 0.5, tileW, tileH);
    const lift = 16;
    g.poly([a.x, a.y - lift, b.x, b.y - lift, c.x, c.y - lift, d.x, d.y - lift]).fill(0xc4a07a);
    g.poly([d.x, d.y - lift, c.x, c.y - lift, c.x, c.y, d.x, d.y]).fill(DESK);
    this.actors.addChild(g);
  }

  private drawAvatar(
    cx: number,
    cy: number,
    x: number,
    y: number,
    tileW: number,
    tileH: number,
    player: PlayerPresence | undefined,
    color: number,
  ): void {
    const pos = this.iso(cx, cy, x, y, tileW, tileH);
    const state: PresenceState = player?.state ?? "idle";
    const bob = Math.sin(this.tick / 18) * (state.startsWith("focusing") ? 2.4 : 1.2);
    const g = new Graphics();
    const alpha = state === "away" ? 0.45 : 1;
    g.ellipse(pos.x, pos.y + 8, 16, 7).fill({ color: 0x000000, alpha: 0.18 });
    g.roundRect(pos.x - 12, pos.y - 28 + bob, 24, 28, 8).fill({ color, alpha });
    g.circle(pos.x, pos.y - 36 + bob, 10).fill({ color: 0xf1d2b0, alpha });
    if (state === "focusing_desk" || state === "focusing_facedown") {
      g.rect(pos.x + 8, pos.y - 18 + bob, 10, 3).fill(0x2b2118);
    }
    if (state === "done") {
      g.circle(pos.x + 12, pos.y - 46 + bob, 4).fill(0xf2d16b);
    }
    this.actors.addChild(g);
    const name = player?.name ?? (this.you ? "waiting…" : "empty desk");
    this.actors.addChild(this.label(name, pos.x, pos.y + 16));
  }

  private drawLight(
    cx: number,
    cy: number,
    tileW: number,
    tileH: number,
    w: number,
    h: number,
  ): void {
    const origin = this.iso(cx, cy, -3.2, 0.4, tileW, tileH);
    const reach = 0.35 + this.progress * 0.9;
    const end = this.iso(cx, cy, -3.2 + 5.4 * reach, 2.4, tileW, tileH);
    this.lighting
      .poly([
        origin.x,
        origin.y - tileH * 2.2,
        origin.x + 18,
        origin.y - tileH * 1.2,
        end.x,
        end.y,
        end.x - 40,
        end.y + 10,
      ])
      .fill({ color: mix(0xffe6a8, 0xffb36b, this.progress), alpha: 0.16 + this.progress * 0.08 });
    this.lighting.rect(0, 0, w, h).fill({ color: 0x0b1220, alpha: this.progress * 0.18 });
  }

  private label(text: string, x: number, y: number): Text {
    const node = new Text({
      text,
      style: {
        fill: 0xf7efe4,
        fontSize: 12,
        fontFamily: "Georgia, serif",
        align: "center",
      },
    });
    node.anchor.set(0.5, 0);
    node.x = x;
    node.y = y;
    return node;
  }
}

function mix(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}
