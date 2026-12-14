const FLAP_MS = 490;
const TAKEOFF_MS = 340;
const SETTLE_MS = 920;
const TWO_PI = Math.PI * 2;

const GLIDE = {
  x: 0,
  y: 0,
  tilt: 0.015,
  wing: 0.53,
  wingTilt: -0.10,
  farWing: 0.45,
  trail: 0,
};

function smootherStep(t) {
  const u = Math.max(0, Math.min(1, t));
  return u * u * u * (u * (u * 6 - 15) + 10);
}

function flyingPose(elapsed) {
  const phase = elapsed / FLAP_MS * TWO_PI;
  const stroke = (Math.cos(phase) + 1) / 2;
  const farStroke = (Math.cos(phase - 0.24) + 1) / 2;
  const flight = {
    x: 35 * Math.sin(elapsed / 410),
    y: 18 * Math.sin(elapsed / 360) - 25 * Math.sin(phase - 0.38),
    tilt: 0.023 + 0.063 * Math.sin(phase + 0.55),
    wing: -0.42 + 1.41 * Math.pow(stroke, 0.92),
    wingTilt: 0.19 - 0.35 * stroke,
    farWing: -0.31 + 1.26 * farStroke,
    trail: 1,
  };
  return blendPose(GLIDE, flight, smootherStep(elapsed / TAKEOFF_MS));
}

function blendPose(from, to, mix) {
  return {
    x: from.x + (to.x - from.x) * mix,
    y: from.y + (to.y - from.y) * mix,
    tilt: from.tilt + (to.tilt - from.tilt) * mix,
    wing: from.wing + (to.wing - from.wing) * mix,
    wingTilt: from.wingTilt + (to.wingTilt - from.wingTilt) * mix,
    farWing: from.farWing + (to.farWing - from.farWing) * mix,
    trail: from.trail + (to.trail - from.trail) * mix,
  };
}

function createFlightClock() {
  let phase = 'idle';
  let startedAt = 0;
  let finishedAt = 0;

  return {
    start(now) {
      phase = 'running';
      startedAt = now;
    },
    finish(now, reducedMotion = false) {
      if (phase === 'running') {
        finishedAt = now;
        phase = reducedMotion ? 'done' : 'settling';
      }
    },
    reset() {
      phase = 'idle';
    },
    at(now, reducedMotion = false) {
      if (phase === 'running') {
        const elapsed = Math.max(0, now - startedAt);
        const pose = reducedMotion ? GLIDE : flyingPose(elapsed);
        return { phase, elapsed, pose, trailTime: elapsed };
      }
      if (phase === 'settling') {
        const elapsed = finishedAt - startedAt;
        const progress = Math.max(0, (now - finishedAt) / SETTLE_MS);
        if (progress < 1 && !reducedMotion) {
          // Keep the current flight rhythm at the start and decelerate into the glide.
          const continuing = elapsed + SETTLE_MS * (progress - progress * progress / 2);
          const pose = blendPose(flyingPose(continuing), GLIDE, smootherStep(progress));
          return { phase, elapsed, pose, trailTime: continuing };
        }
        phase = 'done';
      }
      return { phase, elapsed: phase === 'done' ? finishedAt - startedAt : 0, pose: GLIDE, trailTime: 0 };
    },
  };
}

function renderSwallow(ctx, atlas, width, height, state) {
  const { pose, trailTime } = state;
  const scale = Math.min(width / 1460, height / 1200);
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.translate(width * 0.415, height * 0.65);
  ctx.scale(scale, scale);

  if (pose.trail > 0) {
    const streamlines = [
      { y: 144, offset: 0, length: 242 },
      { y: 232, offset: 0.41, length: 196 },
      { y: -25, offset: 0.72, length: 118 },
    ];
    for (const { y, offset, length } of streamlines) {
      const progress = (trailTime / 1000 + offset) % 1;
      const x = 440 + progress * 275;
      const strength = 0.35 * pose.trail * Math.sin(Math.PI * progress);
      const trail = ctx.createLinearGradient(x, y, x + length, y);
      trail.addColorStop(0, 'rgba(170, 192, 210, 0)');
      trail.addColorStop(0.7, `rgba(170, 192, 210, ${strength})`);
      trail.addColorStop(1, 'rgba(170, 192, 210, 0)');
      ctx.strokeStyle = trail;
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + length, y - 10);
      ctx.stroke();
    }
  }

  ctx.translate(pose.x, pose.y);
  ctx.rotate(pose.tilt);
  // Wing pixels are drawn relative to the feather joint in the atlas.
  ctx.save();
  ctx.translate(27, -25);
  ctx.rotate(-0.49);
  ctx.scale(0.75, pose.farWing * 0.83);
  ctx.globalAlpha = 0.66;
  ctx.drawImage(atlas, 1264, 0, 592, 817, -81, -728, 592, 817);
  ctx.restore();

  ctx.drawImage(atlas, 26, 324, 1024, 491, -322, -146, 1024, 491);

  ctx.save();
  ctx.rotate(pose.wingTilt);
  ctx.scale(0.91, pose.wing * 0.86);
  ctx.drawImage(atlas, 1264, 0, 592, 817, -81, -728, 592, 817);
  ctx.restore();
  ctx.restore();
}

const HEADER_SELECTOR = '[data-testid="stHeader"]';
const RUNNING_ICON_SELECTOR = '[data-testid="stStatusWidgetRunningIcon"] > svg';

export default function mountToolbarLoader() {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return;

  canvas.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('data-elastochka-toolbar-bird', '');
  Object.assign(canvas.style, {
    position: 'absolute',
    pointerEvents: 'none',
    zIndex: '1',
  });

  const atlas = new Image();
  const clock = createFlightClock();
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let nativeIcon = null;
  let header = null;
  let size = null;
  let frame = null;

  function draw(now) {
    frame = null;
    const nextHeader = document.querySelector(HEADER_SELECTOR);
    if (header !== nextHeader) {
      nativeIcon?.removeAttribute('data-elastochka-hidden');
      nativeIcon = null;
      header = nextHeader;
      size = null;
      clock.reset();
      canvas.remove();
    }
    if (!header || !atlas.complete || !atlas.naturalWidth) return;

    const nextIcon = header.querySelector(RUNNING_ICON_SELECTOR);
    const bounds = nextIcon?.getBoundingClientRect();
    const visibleIcon = bounds?.width && bounds.height ? nextIcon : null;
    if (nativeIcon !== visibleIcon) {
      if (visibleIcon && !nativeIcon) clock.start(now);
      if (!visibleIcon && nativeIcon) clock.finish(now, reducedMotion.matches);
      nativeIcon?.removeAttribute('data-elastochka-hidden');
      nativeIcon = visibleIcon;
    }

    if (nativeIcon) {
      const headerBounds = header.getBoundingClientRect();
      size = { width: bounds.width, height: bounds.height };
      Object.assign(canvas.style, {
        right: `${headerBounds.right - bounds.right}px`,
        top: `${bounds.top - headerBounds.top}px`,
        width: `${size.width}px`,
        height: `${size.height}px`,
      });
      if (!canvas.isConnected) header.append(canvas);
    }
    if (!size) return;

    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(size.width * ratio);
    const pixelHeight = Math.round(size.height * ratio);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const state = clock.at(now, reducedMotion.matches);
    renderSwallow(context, atlas, size.width, size.height, state);
    if (nativeIcon && !nativeIcon.hasAttribute('data-elastochka-hidden')) {
      nativeIcon.setAttribute('data-elastochka-hidden', '');
    }
    if (!reducedMotion.matches && (state.phase === 'running' || state.phase === 'settling')) {
      scheduleDraw();
    }
  }

  function scheduleDraw() {
    if (frame === null) frame = requestAnimationFrame(draw);
  }

  const observer = new MutationObserver(scheduleDraw);
  observer.observe(document.body, { childList: true, subtree: true });
  reducedMotion.addEventListener('change', scheduleDraw);
  window.addEventListener('resize', scheduleDraw);
  atlas.addEventListener('load', scheduleDraw);
  atlas.src = ATLAS_URL;
  scheduleDraw();

  return () => {
    if (frame !== null) cancelAnimationFrame(frame);
    observer.disconnect();
    reducedMotion.removeEventListener('change', scheduleDraw);
    window.removeEventListener('resize', scheduleDraw);
    atlas.removeEventListener('load', scheduleDraw);
    nativeIcon?.removeAttribute('data-elastochka-hidden');
    canvas.remove();
  };
}
