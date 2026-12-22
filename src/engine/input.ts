import { VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from './constants';
import type { InputSnapshot, Vec2, WeaponId } from './types';

const WEAPON_KEYS: Record<string, WeaponId> = {
  Digit1: 'sunbolt',
  Digit2: 'scatter',
  Digit3: 'lance',
  Digit4: 'repeater',
  Digit5: 'mortar',
};

const KONAMI_SEQUENCE = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
  'KeyB',
  'KeyA',
];

const GENTLEMAN_WORD = 'GENTLEMAN';

export function detectSecretCode(codeHistory: readonly string[], charHistory: string): boolean {
  if (charHistory.toUpperCase().endsWith(GENTLEMAN_WORD)) return true;
  if (codeHistory.length < KONAMI_SEQUENCE.length) return false;
  const tail = codeHistory.slice(codeHistory.length - KONAMI_SEQUENCE.length);
  return KONAMI_SEQUENCE.every((code, idx) => tail[idx] === code);
}

export class InputManager {
  private keysDown = new Set<string>();
  private keysJustPressed = new Set<string>();
  private mouseDown = false;
  private mouseJustPressed = false;
  private rightMouseJustPressed = false;
  private pointer: Vec2 = { x: VIRTUAL_WIDTH * 0.65, y: VIRTUAL_HEIGHT * 0.5 };
  private usingPointer = false;
  private wheelCycle: -1 | 0 | 1 = 0;

  private touchState: Record<string, boolean> = {};
  private touchJustPressed = new Set<string>();

  private prevGamepadButtons: boolean[] = [];
  private keyHistory: string[] = [];
  private charHistory = '';
  private secretTriggered = false;

  private canvas: HTMLCanvasElement | null = null;
  private onSecretCallback: (() => void) | null = null;

  attach(canvas: HTMLCanvasElement, onSecret?: () => void): void {
    this.canvas = canvas;
    this.onSecretCallback = onSecret ?? null;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);

    canvas.addEventListener('mousemove', this.handleMouseMove);
    canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    canvas.addEventListener('wheel', this.handleWheel, { passive: true });
    canvas.addEventListener('touchstart', this.handleCanvasTouch, { passive: false });
    canvas.addEventListener('touchmove', this.handleCanvasTouch, { passive: false });

    const touchRoot = document.getElementById('touch-controls');
    if (touchRoot) {
      const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
      if (hasTouch) {
        touchRoot.classList.remove('hidden');
      }
      touchRoot.querySelectorAll<HTMLButtonElement>('[data-touch]').forEach((btn) => {
        const action = btn.dataset.touch ?? '';
        const press = (e: Event) => {
          e.preventDefault();
          if (!this.touchState[action]) {
            this.touchJustPressed.add(action);
          }
          this.touchState[action] = true;
          btn.classList.add('active');
        };
        const release = (e: Event) => {
          e.preventDefault();
          this.touchState[action] = false;
          btn.classList.remove('active');
        };
        btn.addEventListener('touchstart', press, { passive: false });
        btn.addEventListener('touchend', release, { passive: false });
        btn.addEventListener('touchcancel', release, { passive: false });
        btn.addEventListener('mousedown', press);
        btn.addEventListener('mouseup', release);
        btn.addEventListener('mouseleave', release);
      });
    }
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (
      [
        'ArrowUp',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
        'Space',
      ].includes(e.code)
    ) {
      e.preventDefault();
    }
    if (!this.keysDown.has(e.code)) {
      this.keysJustPressed.add(e.code);
      this.keyHistory.push(e.code);
      if (this.keyHistory.length > 20) this.keyHistory.shift();
      if (e.key.length === 1 && /[a-zA-Z]/.test(e.key)) {
        this.charHistory = (this.charHistory + e.key.toUpperCase()).slice(-16);
      }
      if (!this.secretTriggered && detectSecretCode(this.keyHistory, this.charHistory)) {
        this.secretTriggered = true;
        this.onSecretCallback?.();
      }
    }
    this.keysDown.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keysDown.clear();
    this.mouseDown = false;
    this.touchState = {};
  };

  private updatePointerFromClient(clientX: number, clientY: number): void {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.pointer = {
      x: ((clientX - rect.left) / rect.width) * VIRTUAL_WIDTH,
      y: ((clientY - rect.top) / rect.height) * VIRTUAL_HEIGHT,
    };
    this.usingPointer = true;
  }

  private handleMouseMove = (e: MouseEvent): void => {
    this.updatePointerFromClient(e.clientX, e.clientY);
  };

  private handleMouseDown = (e: MouseEvent): void => {
    this.updatePointerFromClient(e.clientX, e.clientY);
    if (e.button === 0) {
      if (!this.mouseDown) this.mouseJustPressed = true;
      this.mouseDown = true;
    } else if (e.button === 2) {
      this.rightMouseJustPressed = true;
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.mouseDown = false;
    }
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleWheel = (e: WheelEvent): void => {
    if (e.deltaY > 0) this.wheelCycle = 1;
    else if (e.deltaY < 0) this.wheelCycle = -1;
  };

  private handleCanvasTouch = (e: TouchEvent): void => {
    if (e.touches.length > 0) {
      const t = e.touches[0];
      this.updatePointerFromClient(t.clientX, t.clientY);
    }
  };

  getPointer(): Vec2 {
    return this.pointer;
  }

  poll(): InputSnapshot {
    let moveX = 0;
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft') || this.touchState.left) {
      moveX -= 1;
    }
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight') || this.touchState.right) {
      moveX += 1;
    }

    let jumpHeld =
      this.keysDown.has('KeyW') ||
      this.keysDown.has('Space') ||
      this.keysDown.has('ArrowUp') ||
      Boolean(this.touchState.jump);
    let jumpPressed =
      this.keysJustPressed.has('KeyW') ||
      this.keysJustPressed.has('Space') ||
      this.keysJustPressed.has('ArrowUp') ||
      this.touchJustPressed.has('jump');

    let fireHeld =
      this.mouseDown ||
      this.keysDown.has('KeyJ') ||
      this.keysDown.has('KeyZ') ||
      Boolean(this.touchState.fire);
    let firePressed =
      this.mouseJustPressed ||
      this.keysJustPressed.has('KeyJ') ||
      this.keysJustPressed.has('KeyZ') ||
      this.touchJustPressed.has('fire');

    let bashPressed =
      this.rightMouseJustPressed ||
      this.keysJustPressed.has('ShiftLeft') ||
      this.keysJustPressed.has('ShiftRight') ||
      this.keysJustPressed.has('KeyK') ||
      this.keysJustPressed.has('KeyX') ||
      this.keysJustPressed.has('KeyE') ||
      this.touchJustPressed.has('bash');

    let pausePressed =
      this.keysJustPressed.has('Escape') || this.keysJustPressed.has('KeyP');
    const mutePressed = this.keysJustPressed.has('KeyM');
    let confirmPressed =
      this.keysJustPressed.has('Enter') ||
      this.keysJustPressed.has('Space') ||
      this.mouseJustPressed;
    let backPressed =
      this.keysJustPressed.has('Escape') || this.keysJustPressed.has('Backspace');

    let weaponSelect: WeaponId | null = null;
    for (const [code, weapon] of Object.entries(WEAPON_KEYS)) {
      if (this.keysJustPressed.has(code)) {
        weaponSelect = weapon;
        break;
      }
    }

    let weaponCycle: -1 | 0 | 1 = this.wheelCycle;
    if (this.keysJustPressed.has('KeyQ') || this.touchJustPressed.has('weaponPrev')) {
      weaponCycle = -1;
    }
    if (this.keysJustPressed.has('Tab') || this.touchJustPressed.has('weaponNext')) {
      weaponCycle = 1;
    }

    let aimDir: Vec2 | null = null;
    if (this.keysDown.has('KeyI')) aimDir = { x: moveX * 0.5, y: -1 };
    if (this.keysDown.has('KeyL')) aimDir = { x: 1, y: aimDir ? aimDir.y : 0 };

    // Poll standard Gamepad API if connected
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads?.[0];
    if (pad) {
      const lx = pad.axes[0] ?? 0;
      if (Math.abs(lx) > 0.22) moveX = lx > 0 ? 1 : -1;
      if (pad.buttons[14]?.pressed) moveX = -1;
      if (pad.buttons[15]?.pressed) moveX = 1;

      const rx = pad.axes[2] ?? 0;
      const ry = pad.axes[3] ?? 0;
      if (Math.hypot(rx, ry) > 0.28) {
        aimDir = { x: rx, y: ry };
        this.usingPointer = false;
      }

      const btnDown = (idx: number) => Boolean(pad.buttons[idx]?.pressed);
      const btnJust = (idx: number) => btnDown(idx) && !this.prevGamepadButtons[idx];

      if (btnDown(0)) jumpHeld = true;
      if (btnJust(0)) {
        jumpPressed = true;
        confirmPressed = true;
      }
      if (btnDown(7) || btnDown(2)) fireHeld = true;
      if (btnJust(7) || btnJust(2)) firePressed = true;
      if (btnJust(1) || btnJust(6)) bashPressed = true;
      if (btnJust(4)) weaponCycle = -1;
      if (btnJust(5)) weaponCycle = 1;
      if (btnJust(9)) pausePressed = true;
      if (btnJust(1)) backPressed = true;

      this.prevGamepadButtons = pad.buttons.map((b) => b.pressed);
    }

    // Clear one-shot buffers
    this.keysJustPressed.clear();
    this.touchJustPressed.clear();
    this.mouseJustPressed = false;
    this.rightMouseJustPressed = false;
    this.wheelCycle = 0;

    return {
      moveX,
      jumpPressed,
      jumpHeld,
      fireHeld,
      firePressed,
      bashPressed,
      pausePressed,
      mutePressed,
      confirmPressed,
      backPressed,
      weaponSelect,
      weaponCycle,
      aimPointer: this.usingPointer ? this.pointer : null,
      aimDir,
      usingPointer: this.usingPointer,
    };
  }
}
