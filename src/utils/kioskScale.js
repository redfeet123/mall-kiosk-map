/**
 * Shared scaling helpers for the kiosk layout.
 *
 * The UI is designed on a 1920x1080 landscape canvas. On other landscape
 * screens we scale uniformly so the design fits BOTH width and height
 * (no clipping), and the extra space on wider/taller screens is given
 * to the layout instead of being cut off.
 */

export const BASE_WIDTH = 1920;
export const BASE_HEIGHT = 1080;

/**
 * Uniform scale factor that fits the 1920x1080 design into the window.
 * @returns {number}
 */
export const getKioskScale = () =>
    Math.min(window.innerWidth / BASE_WIDTH, window.innerHeight / BASE_HEIGHT);

/**
 * WebGL pixel ratio that matches the physical screen resolution after the
 * CSS scale is applied, so the map stays sharp on 4K / large displays.
 * Clamped to [1, MAX_RENDER_PIXEL_RATIO] to keep GPU load reasonable.
 * @returns {number}
 */
export const MAX_RENDER_PIXEL_RATIO = 3;

export const getRenderPixelRatio = () => {
    const ratio = getKioskScale() * (window.devicePixelRatio || 1);
    return Math.min(Math.max(ratio, 1), MAX_RENDER_PIXEL_RATIO);
};

