// 使用 KeyboardEvent.code 记录物理按键，支持同时按下多个键。
export function createInput(mouseTarget = window) {
  const pressedKeys = new Set();
  const pressedMouseButtons = new Set();
  const mouse = { x: 0, y: 0, deltaX: 0, deltaY: 0, wheelDelta: 0 };
  let pointerLockError = '';
  let lockInFlight = false;
  let lastUnlockAt = 0;

  function onKeyDown(event) {
    pressedKeys.add(event.code);
  }

  function onKeyUp(event) {
    pressedKeys.delete(event.code);
  }

  function updateMousePosition(event) {
    // 浏览器内容区域内的坐标，单位为 CSS 像素，左上角为原点。
    mouse.x = event.clientX;
    mouse.y = event.clientY;
  }

  function onMouseMove(event) {
    updateMousePosition(event);
    if (mouseTarget !== window && document.pointerLockElement !== mouseTarget) {
      return;
    }
    // 过滤 Windows Chromium Pointer Lock 偶发的单帧光标跳变毛刺，避免自由视角突变
    if (Math.abs(event.movementX) > 220 || Math.abs(event.movementY) > 220) {
      return;
    }
    mouse.deltaX += Math.max(-140, Math.min(140, event.movementX));
    mouse.deltaY += Math.max(-140, Math.min(140, event.movementY));
  }

  function onWheel(event) {
    if (event.ctrlKey) {
      return;
    }
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
    mouse.wheelDelta += event.deltaY * unit;
  }

  function onPointerLockError() {
    pointerLockError = '鼠标锁定未成功，请再次点击画面，并检查浏览器权限。';
  }

  function requestPointerLock({ silent = false } = {}) {
    if (document.pointerLockElement === mouseTarget || lockInFlight) {
      return;
    }
    if (typeof mouseTarget.requestPointerLock !== 'function') {
      if (!silent) pointerLockError = '当前浏览器不支持鼠标指针锁定。';
      return;
    }
    if (!silent) pointerLockError = '';
    lockInFlight = true;
    try {
      // 必须由玩家点击触发。兼容返回 Promise 或不返回值的浏览器。
      const result = mouseTarget.requestPointerLock();
      if (result && typeof result.then === 'function') {
        result.then(() => {
          lockInFlight = false;
        }).catch(() => {
          lockInFlight = false;
          if (!silent && performance.now() - lastUnlockAt >= 1400) {
            onPointerLockError();
          }
        });
      } else {
        lockInFlight = false;
      }
    } catch {
      lockInFlight = false;
      if (!silent && performance.now() - lastUnlockAt >= 1400) {
        onPointerLockError();
      }
    }
  }

  function onMouseTargetClick() {
    requestPointerLock({ silent: false });
  }

  function onMouseTargetMouseDown(event) {
    if (event.button === 0) {
      requestPointerLock({ silent: true });
    }
  }

  function onPointerLockChange() {
    if (document.pointerLockElement !== mouseTarget) {
      lastUnlockAt = performance.now();
    }
    lockInFlight = false;
    clearPressedState();
    pointerLockError = '';
  }

  function onContextMenu(event) {
    if (document.pointerLockElement === mouseTarget) {
      event.preventDefault();
    }
  }

  function resetMouseMovement() {
    mouse.deltaX = 0;
    mouse.deltaY = 0;
    mouse.wheelDelta = 0;
  }

  function onMouseDown(event) {
    updateMousePosition(event);
    pressedMouseButtons.add(event.button);
  }

  function onMouseUp(event) {
    updateMousePosition(event);
    pressedMouseButtons.delete(event.button);
  }

  function clearPressedState() {
    pressedKeys.clear();
    pressedMouseButtons.clear();
    resetMouseMovement();
  }

  function onVisibilityChange() {
    if (document.hidden) {
      clearPressedState();
    }
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  document.addEventListener('mousemove', onMouseMove);
  mouseTarget.addEventListener('mouseleave', resetMouseMovement);
  mouseTarget.addEventListener('click', onMouseTargetClick);
  mouseTarget.addEventListener('mousedown', onMouseTargetMouseDown);
  mouseTarget.addEventListener('contextmenu', onContextMenu);
  mouseTarget.addEventListener('wheel', onWheel, { passive: false });
  document.addEventListener('pointerlockchange', onPointerLockChange);
  document.addEventListener('pointerlockerror', onPointerLockError);
  window.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('blur', clearPressedState);
  document.addEventListener('visibilitychange', onVisibilityChange);

  return {
    mouse,
    resetMouseMovement,
    requestPointerLock,

    get pointerLocked() {
      return document.pointerLockElement === mouseTarget;
    },

    get pointerLockError() {
      return pointerLockError;
    },

    isPressed(code) {
      return pressedKeys.has(code);
    },

    // button 为 0 时表示左键，1 表示中键，2 表示右键。
    isMousePressed(button) {
      return pressedMouseButtons.has(button);
    },

    dispose() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('mousemove', onMouseMove);
      mouseTarget.removeEventListener('mouseleave', resetMouseMovement);
      mouseTarget.removeEventListener('click', onMouseTargetClick);
      mouseTarget.removeEventListener('mousedown', onMouseTargetMouseDown);
      mouseTarget.removeEventListener('contextmenu', onContextMenu);
      mouseTarget.removeEventListener('wheel', onWheel);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      document.removeEventListener('pointerlockerror', onPointerLockError);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('blur', clearPressedState);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (document.pointerLockElement === mouseTarget) {
        document.exitPointerLock();
      }
      clearPressedState();
    },
  };
}
