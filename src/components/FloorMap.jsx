import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils';
import { getRenderPixelRatio } from '../utils/kioskScale';
import { DEFAULT_NAVIGATION_DATA } from '../data/defaultNavigation';
import { snapOrthogonalPath, sampleUniformPath, roundPathCorners, computePathLength } from '../utils/routeGeometry';

const OFFSET_X = 960;
const OFFSET_Y = 540;

const FLOOR_ORDER = ['ground-floor', 'first-floor', 'restaurant-floor'];
const FLOOR_SPACING = 610;

const FLOOR_META = {
    'ground-floor': { code: 'GF', label: 'GROUND FLOOR', y: 0 },
    'first-floor': { code: '1F', label: 'FIRST FLOOR', y: FLOOR_SPACING },
    'restaurant-floor': { code: 'RF', label: 'RESTAURANT FLOOR', y: FLOOR_SPACING * 2 },
};

// Higher architectural isometric pitch (~41°) so the mall isn't foreshortened/squashed vertically
const DEFAULT_CAM_OFFSET = new THREE.Vector3(140, 700, 780);

const NORTH_WALK_BLUE = 0x3a6a95;
const NORTH_WALK_BLUE_HEX = '#3A6A95';

const ICON_NAMES = [
    'elevator',
    'entry',
    'escalator_up',
    'escalator_down',
    'exit',
    'parking',
    'stairs',
    'male-restroom',
    'female-restroom',
];

// Authentic brand color schemes sampled from each store's official logo
const BRAND_COLORS = {
    urbansole:          { wall: 0x0b56a6, fill: 0xdbeafe, badge: '#0b56a6' },
    sketchers:          { wall: 0x0a2a54, fill: 0xdce7f5, badge: '#0a2a54' },
    ndure:              { wall: 0xb01438, fill: 0xfae1e7, badge: '#b01438' },
    levis:              { wall: 0xc8102e, fill: 0xfce2e6, badge: '#c8102e' },
    hush_puppies:       { wall: 0x3b3832, fill: 0xf0e9dc, badge: '#3b3832' },
    bata:               { wall: 0xe30613, fill: 0xfee2e4, badge: '#e30613' },
    stylo:              { wall: 0xe0007a, fill: 0xfce1f0, badge: '#e0007a' },
    companion:          { wall: 0x2d343e, fill: 0xe6e9ee, badge: '#2d343e' },
    walk_eaze:          { wall: 0x4b5563, fill: 0xeaecef, badge: '#4b5563' },
    mcdonalds:          { wall: 0xd99600, fill: 0xfef3c7, badge: '#c27803' },
    froth:              { wall: 0x6b18f0, fill: 0xede9fe, badge: '#6b18f0' },
    engine:             { wall: 0xe11d2a, fill: 0xfee2e4, badge: '#e11d2a' },
    'shahzaib-saeed':   { wall: 0x1f242c, fill: 0xeeeae0, badge: '#1f242c' },
    'habib-metro-bank': { wall: 0x007a3d, fill: 0xdcfce7, badge: '#007a3d' },
    'bed-bath':         { wall: 0x255485, fill: 0xe0ecf8, badge: '#255485' },
    login:              { wall: 0x262a30, fill: 0xe5e7eb, badge: '#262a30' },
    'peak-a-bear':      { wall: 0xf25420, fill: 0xffedd5, badge: '#f25420' },
    sujing:             { wall: 0xb5922b, fill: 0xf6efd7, badge: '#9a7818' },
    angeethi:           { wall: 0x6e5638, fill: 0xf3ece1, badge: '#6e5638' },
    'dinning-table':    { wall: 0x3a322d, fill: 0xede8e3, badge: '#3a322d' },
};

const PALETTE = {
    background: 0xeceef2,
    slabTop: 0xf7f4ec,
    slabSide: 0xcbc5b9,
    corridorTop: 0xe8e4db,
    categories: {
        retail:  { wall: 0x3a6a95, fill: 0xe2eef7, badge: '#3A6A95', height: 24, thickness: 4.6 },
        food:    { wall: 0xcf6a54, fill: 0xfce7e2, badge: '#cf6a54', height: 24, thickness: 4.6 },
        fun:     { wall: 0x8a67ab, fill: 0xf0e7f8, badge: '#8a67ab', height: 26, thickness: 4.6 },
        banking: { wall: 0x3b7886, fill: 0xdff1f5, badge: '#3b7886', height: 24, thickness: 4.6 },
        service: { wall: NORTH_WALK_BLUE, fill: 0xe3edf6, badge: NORTH_WALK_BLUE_HEX, height: 12, thickness: 3.0 },
        empty:   { wall: 0xbcb7ac, fill: 0xf0ede6, badge: '#94a3b8', height: 14, thickness: 2.8 },
    },
};

const FLAT_SERVICE_ICONS = new Set(['entry', 'exit', 'escalator_up', 'escalator_down', 'parking']);

function getUnitStyle(props, floorKey) {
    const rawId = (props.id || '').toLowerCase();
    const normalizedId = rawId.replace(/-[0-9]$/, '');
    const catFallback =
        props.type === 'empty' || (floorKey === 'first-floor' && rawId.includes('e-shop'))
            ? PALETTE.categories.empty
            : (PALETTE.categories[props.type] || PALETTE.categories.empty);

    const brand = BRAND_COLORS[rawId] || BRAND_COLORS[normalizedId];
    const height =
        props.type === 'service' && FLAT_SERVICE_ICONS.has(props.icon)
            ? 5
            : catFallback.height;

    if (brand && props.type !== 'empty' && props.type !== 'service') {
        return {
            wall: brand.wall,
            fill: brand.fill,
            badge: brand.badge,
            height,
            thickness: catFallback.thickness,
        };
    }

    return {
        wall: catFallback.wall,
        fill: catFallback.fill,
        badge: catFallback.badge,
        height,
        thickness: catFallback.thickness,
    };
}

function extractPolygonPoints(coords) {
    const pts = [];
    for (let i = 0; i < coords.length; i++) {
        const x = coords[i][0] - OFFSET_X;
        const y = coords[i][1] - OFFSET_Y;
        const prev = pts[pts.length - 1];
        if (!prev || Math.hypot(x - prev.x, y - prev.y) > 0.5) {
            pts.push(new THREE.Vector2(x, y));
        }
    }
    if (pts.length > 1 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 0.5) {
        pts.pop();
    }
    return pts;
}

function createShapeFromPoints(pts) {
    if (pts.length < 3) return null;
    const shape = new THREE.Shape();
    shape.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
        shape.lineTo(pts[i].x, pts[i].y);
    }
    shape.closePath();
    return shape;
}

/**
 * Build hollow 3D perimeter boundary walls along a polygon's edges (no filled box top).
 * Inset slightly inward so adjacent brand units never z-fight on shared walls.
 */
function createBoundaryWallsGeometry(pts, height, thickness) {
    if (pts.length < 3) return null;

    let signedArea = 0;
    for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        signedArea += a.x * b.y - b.x * a.y;
    }
    const inwardSign = signedArea >= 0 ? 1 : -1;

    const inset = thickness * 0.58;
    const trim = Math.max(0, 2 * (inset - thickness / 2));
    const segments = [];

    for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const dx = b.x - a.x;
        const dz = b.y - a.y;
        const len = Math.hypot(dx, dz);
        if (len < 1.5) continue;

        const nx = (-dz / len) * inwardSign;
        const nz = (dx / len) * inwardSign;

        const segLen = Math.max(1, len - trim);
        const mx = (a.x + b.x) / 2 + nx * inset;
        const mz = (a.y + b.y) / 2 + nz * inset;
        const angle = -Math.atan2(dz, dx);

        const segGeo = new THREE.BoxGeometry(segLen, height, thickness);
        segGeo.rotateY(angle);
        segGeo.translate(mx, height / 2, mz);
        segments.push(segGeo);
    }

    if (segments.length === 0) return null;
    const merged = mergeGeometries(segments, false);
    segments.forEach((g) => g.dispose());
    return merged;
}

function computeFloorBounds(features) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    features.forEach((f) => {
        const ring = f.geometry?.coordinates?.[0];
        if (!ring) return;
        ring.forEach(([x, y]) => {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        });
    });
    if (!Number.isFinite(minX)) {
        return { minX: 200, maxX: 1720, minY: 315, maxY: 745 };
    }
    return { minX, maxX, minY, maxY };
}

function createRoundedRectShape(x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    const shape = new THREE.Shape();
    shape.moveTo(x + r, y);
    shape.lineTo(x + width - r, y);
    shape.quadraticCurveTo(x + width, y, x + width, y + r);
    shape.lineTo(x + width, y + height - r);
    shape.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    shape.lineTo(x + r, y + height);
    shape.quadraticCurveTo(x, y + height, x, y + height - r);
    shape.lineTo(x, y + r);
    shape.quadraticCurveTo(x, y, x + r, y);
    shape.closePath();
    return shape;
}

function createDropShadowTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.filter = 'blur(26px)';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.30)';
    ctx.beginPath();
    ctx.roundRect(56, 44, canvas.width - 112, canvas.height - 88, 28);
    ctx.fill();
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
}

/**
 * Create a seamless repeating flowing-chevron texture for the 3D wayfinding ribbon.
 * Chevrons point toward +U so decreasing offset.x animates flow from Start -> Destination.
 */
function createChevronRibbonTexture(edgeHex, centerHex, maxAnisotropy) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0, edgeHex);
    grad.addColorStop(0.5, centerHex);
    grad.addColorStop(1, edgeHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 64);

    // Crisp forward chevron (>)
    ctx.beginPath();
    ctx.moveTo(42, 15);
    ctx.lineTo(82, 32);
    ctx.lineTo(42, 49);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = maxAnisotropy;
    texture.needsUpdate = true;
    return texture;
}

/**
 * Create a compact upright North Walk blue "START" badge for upper-floor routes (1F / RF).
 */
function createRouteStartTexture(maxAnisotropy) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 112;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 256, 112);

    ctx.beginPath();
    ctx.roundRect(14, 16, 228, 80, 40);
    ctx.fillStyle = NORTH_WALK_BLUE_HEX;
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 38px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('START', 128, 58);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = maxAnisotropy;
    texture.needsUpdate = true;
    return texture;
}

/**
 * Build a flat, smooth-cornered 3D wayfinding ribbon along a 2D point list in the XZ plane.
 * U coordinate runs along arc length (for flowing chevrons); V runs across ribbon width (0..1).
 */
function createRibbonGeometry(pts2D, y, halfWidth, uvRepeatLen = 36) {
    const n = pts2D.length;
    if (n < 2) return null;

    const positions = new Float32Array(n * 2 * 3);
    const uvs = new Float32Array(n * 2 * 2);
    const indices = [];

    let cumDist = 0;
    for (let i = 0; i < n; i++) {
        const curr = pts2D[i];
        if (i > 0) {
            cumDist += Math.hypot(curr.x - pts2D[i - 1].x, curr.y - pts2D[i - 1].y);
        }

        let tx = 0;
        let tz = 0;
        if (i === 0) {
            tx = pts2D[1].x - curr.x;
            tz = pts2D[1].y - curr.y;
        } else if (i === n - 1) {
            tx = curr.x - pts2D[n - 2].x;
            tz = curr.y - pts2D[n - 2].y;
        } else {
            const dx1 = curr.x - pts2D[i - 1].x;
            const dz1 = curr.y - pts2D[i - 1].y;
            const l1 = Math.hypot(dx1, dz1) || 1;
            const dx2 = pts2D[i + 1].x - curr.x;
            const dz2 = pts2D[i + 1].y - curr.y;
            const l2 = Math.hypot(dx2, dz2) || 1;
            tx = dx1 / l1 + dx2 / l2;
            tz = dz1 / l1 + dz2 / l2;
        }
        const tLen = Math.hypot(tx, tz) || 1;
        tx /= tLen;
        tz /= tLen;

        // Perpendicular normal in XZ plane
        const nx = tz;
        const nz = -tx;

        const wx = curr.x - OFFSET_X;
        const wz = curr.y - OFFSET_Y;

        const vIdx = i * 2;
        positions[vIdx * 3] = wx + nx * halfWidth;
        positions[vIdx * 3 + 1] = y;
        positions[vIdx * 3 + 2] = wz + nz * halfWidth;

        positions[(vIdx + 1) * 3] = wx - nx * halfWidth;
        positions[(vIdx + 1) * 3 + 1] = y;
        positions[(vIdx + 1) * 3 + 2] = wz - nz * halfWidth;

        const u = cumDist / uvRepeatLen;
        uvs[vIdx * 2] = u;
        uvs[vIdx * 2 + 1] = 0;
        uvs[(vIdx + 1) * 2] = u;
        uvs[(vIdx + 1) * 2 + 1] = 1;

        if (i < n - 1) {
            const a = vIdx;
            const b = vIdx + 1;
            const c = vIdx + 2;
            const d = vIdx + 3;
            indices.push(a, b, c, b, d, c);
        }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return { geometry: geo, totalIndices: indices.length, segmentCount: n - 1 };
}

/**
 * Create a clean directional arrowhead mesh at the destination end of the ribbon.
 */
function createArrowheadMesh(x, y, z, angleY, colorHex, scale = 1) {
    const shape = new THREE.Shape();
    shape.moveTo(15 * scale, 0);
    shape.lineTo(-10 * scale, 11 * scale);
    shape.lineTo(-5 * scale, 0);
    shape.lineTo(-10 * scale, -11 * scale);
    shape.closePath();

    const geo = new THREE.ShapeGeometry(shape);
    const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.98,
        depthTest: false,
        depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = Math.PI / 2;
    mesh.rotation.z = angleY;
    mesh.position.set(x, y, z);
    return mesh;
}

/**
 * Create a floor-locked North Walk official blue (#3A6A95) service icon badge texture.
 * Automatically trims empty SVG canvas margins so every facility symbol renders bold and crisp.
 */
function createServiceIconBadgeTexture(iconName, maxAnisotropy, onReady) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    const drawBase = () => {
        ctx.clearRect(0, 0, 256, 256);
        ctx.save();
        ctx.beginPath();
        ctx.arc(128, 128, 114, 0, Math.PI * 2);
        ctx.fillStyle = NORTH_WALK_BLUE_HEX;
        ctx.fill();
        ctx.lineWidth = 14;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.restore();
    };

    drawBase();

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = maxAnisotropy;
    texture.needsUpdate = true;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
        // Rasterize SVG into a temp canvas and compute tight non-transparent bounding box
        const tmp = document.createElement('canvas');
        tmp.width = 256;
        tmp.height = 256;
        const tctx = tmp.getContext('2d');
        tctx.drawImage(img, 0, 0, 256, 256);

        let minX = 256;
        let minY = 256;
        let maxX = 0;
        let maxY = 0;
        try {
            const data = tctx.getImageData(0, 0, 256, 256).data;
            for (let y = 0; y < 256; y++) {
                for (let x = 0; x < 256; x++) {
                    if (data[(y * 256 + x) * 4 + 3] > 20) {
                        if (x < minX) minX = x;
                        if (x > maxX) maxX = x;
                        if (y < minY) minY = y;
                        if (y > maxY) maxY = y;
                    }
                }
            }
        } catch {
            minX = 0; minY = 0; maxX = 255; maxY = 255;
        }

        const cropW = maxX > minX ? maxX - minX + 1 : 256;
        const cropH = maxY > minY ? maxY - minY + 1 : 256;
        const srcX = maxX > minX ? minX : 0;
        const srcY = maxY > minY ? minY : 0;

        // Tint cropped artwork crisp pure white so it stands out cleanly on #3A6A95
        const whiteCanvas = document.createElement('canvas');
        whiteCanvas.width = 256;
        whiteCanvas.height = 256;
        const wctx = whiteCanvas.getContext('2d');
        const maxDraw = 138;
        const scale = Math.min(maxDraw / cropW, maxDraw / cropH);
        const dw = cropW * scale;
        const dh = cropH * scale;
        const dx = (256 - dw) / 2;
        const dy = (256 - dh) / 2;

        wctx.drawImage(tmp, srcX, srcY, cropW, cropH, dx, dy, dw, dh);
        wctx.globalCompositeOperation = 'source-in';
        wctx.fillStyle = '#ffffff';
        wctx.fillRect(0, 0, 256, 256);

        drawBase();
        ctx.drawImage(whiteCanvas, 0, 0);
        texture.needsUpdate = true;
        if (onReady) onReady();
    };
    img.src = `/assets/icons/${iconName}.svg`;

    return texture;
}

/**
 * Create a high-DPI floor-locked 3D store plaque (logo disc + brand-colored name pill).
 * Locked directly to the floor mesh so it never swims, drifts, or bounces.
 */
function createStorePlaqueTexture(name, logoSrc, brandHex, maxAnisotropy, onReady) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    const drawPlaque = (img) => {
        ctx.clearRect(0, 0, 512, 512);

        // Circular white logo disc with brand-colored border
        const cx = 256;
        const cy = 192;
        const r = 132;

        ctx.save();
        ctx.shadowColor = 'rgba(15, 23, 42, 0.22)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 8;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.restore();

        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r - 6, 0, Math.PI * 2);
        ctx.clip();
        if (img && img.naturalWidth > 0) {
            const box = 184;
            const scale = Math.min(box / img.naturalWidth, box / img.naturalHeight);
            const dw = img.naturalWidth * scale;
            const dh = img.naturalHeight * scale;
            ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
        } else {
            ctx.fillStyle = brandHex;
            ctx.font = '800 84px system-ui, -apple-system, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText((name || '?').slice(0, 2).toUpperCase(), cx, cy + 4);
        }
        ctx.restore();

        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.lineWidth = 18;
        ctx.strokeStyle = brandHex;
        ctx.stroke();

        // Brand-colored pill with crisp uppercase store name
        const label = (name || '').toUpperCase();
        let fontSize = 46;
        ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
        while (ctx.measureText(label).width > 380 && fontSize > 24) {
            fontSize -= 2;
            ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
        }
        const textW = ctx.measureText(label).width;
        const pillW = Math.min(480, Math.max(210, textW + 76));
        const pillH = 82;
        const pillX = (512 - pillW) / 2;
        const pillY = 358;

        ctx.save();
        ctx.shadowColor = 'rgba(15, 23, 42, 0.18)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 5;
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, pillH, 41);
        ctx.fillStyle = brandHex;
        ctx.fill();
        ctx.restore();

        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, pillH, 41);
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 256, pillY + pillH / 2 + 2);
    };

    drawPlaque(null);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = maxAnisotropy;
    texture.needsUpdate = true;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
        drawPlaque(img);
        texture.needsUpdate = true;
        if (onReady) onReady();
    };
    img.onerror = () => {
        if (!img.src.endsWith('/assets/logos/default.png')) {
            img.src = '/assets/logos/default.png';
        }
    };
    img.src = logoSrc;

    return texture;
}

/**
 * Create a floor-locked North Walk official blue (#3A6A95) floor badge plaque (GF / 1F / RF).
 */
function createFloorPlaqueTexture(code, label, maxAnisotropy) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 220;
    const ctx = canvas.getContext('2d');

    ctx.clearRect(0, 0, 512, 220);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(14, 14, 484, 192, 40);
    ctx.fillStyle = NORTH_WALK_BLUE_HEX;
    ctx.fill();
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 94px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(code, 256, 86);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.font = '700 32px system-ui, -apple-system, sans-serif';
    ctx.fillText(label, 256, 162);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = maxAnisotropy;
    texture.needsUpdate = true;
    return texture;
}

/**
 * Create a floor-locked "YOU ARE HERE" badge texture in North Walk blue (#3A6A95).
 */
function createYouAreHereTexture(maxAnisotropy) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 192;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 512, 192);

    ctx.beginPath();
    ctx.roundRect(18, 28, 476, 136, 68);
    ctx.fillStyle = NORTH_WALK_BLUE_HEX;
    ctx.fill();
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // Location dot
    ctx.beginPath();
    ctx.arc(82, 96, 22, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 44px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('YOU ARE HERE', 124, 98);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = maxAnisotropy;
    texture.needsUpdate = true;
    return texture;
}

function applyFloorVisibilityAndOpacity(group, opacity) {
    group.visible = opacity > 0.02;
    if (!group.visible) return;

    const isSolid = opacity >= 0.99;

    group.traverse((obj) => {
        if (obj.userData?.isShadowPlane && obj.material) {
            obj.material.opacity = 0.22 * opacity;
            return;
        }
        if (obj.userData?.isFloorOverlay && obj.material) {
            // Store plaques, service icons, and YOU ARE HERE markers show crisp on active floor only
            obj.visible = isSolid;
            return;
        }
        if (obj.userData?.isFloorTag && obj.material) {
            obj.visible = isSolid;
            obj.material.opacity = 1.0;
            return;
        }
        if (obj.isLineSegments && obj.material) {
            obj.material.opacity = (obj.userData?.baseOpacity ?? 0.2) * opacity;
            return;
        }
        if (obj.isMesh && obj.material) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            mats.forEach((m) => {
                const target = (m.userData?.baseOpacity ?? 1) * opacity;
                m.opacity = target;
                const needTransparent = !isSolid || target < 0.99;
                if (m.transparent !== needTransparent) {
                    m.transparent = needTransparent;
                    m.depthWrite = !needTransparent;
                    m.needsUpdate = true;
                }
            });
        }
    });
}

const FloorMap = ({
    floor,
    floorPayloads,
    routes,
    selectedId,
    onMapClick,
    onFloorChange,
    showRoute,
    resetSignal,
}) => {
    const [viewMode, setViewMode] = useState('stacked'); // 'stacked' | 'single'

    const mountRef = useRef(null);
    const sceneRef = useRef(new THREE.Scene());
    const rendererRef = useRef(null);
    const cameraRef = useRef(null);
    const controlsRef = useRef(null);

    const floorGroupsRef = useRef({});
    const floorUnitsRef = useRef({});
    const interactiveMeshesRef = useRef([]);

    const routeStartTextureRef = useRef(null);
    const shadowTextureRef = useRef(null);
    const youAreHereTextureRef = useRef(null);
    const serviceIconTexturesRef = useRef(new Map());
    const animationFrameRef = useRef(null);
    const isUnmountingRef = useRef(false);

    // Camera transition state
    const cameraAnimRef = useRef({
        active: false,
        targetY: FLOOR_META[floor]?.y ?? 0,
        targetX: 0,
        targetZ: 0,
        targetZoom: 1.0,
        resetAngle: false,
    });

    const onMapClickRef = useRef(onMapClick);
    const onFloorChangeRef = useRef(onFloorChange);
    const floorRef = useRef(floor);
    const viewModeRef = useRef(viewMode);

    useEffect(() => { onMapClickRef.current = onMapClick; }, [onMapClick]);
    useEffect(() => { onFloorChangeRef.current = onFloorChange; }, [onFloorChange]);
    useEffect(() => { floorRef.current = floor; }, [floor]);
    useEffect(() => { viewModeRef.current = viewMode; }, [viewMode]);

    const clearRoutes = useCallback((scene) => {
        const oldRoutes = scene.children.filter((obj) => obj.name === 'active-route');
        oldRoutes.forEach((routeObj) => {
            routeObj.traverse((child) => {
                if (child.geometry) child.geometry.dispose();
                if (child.material) {
                    const mats = Array.isArray(child.material) ? child.material : [child.material];
                    mats.forEach((m) => {
                        if (m.map && m.map !== routeStartTextureRef.current) m.map.dispose();
                        m.dispose();
                    });
                }
            });
            scene.remove(routeObj);
        });
    }, []);

    const drawDynamicRoute = useCallback((scene, targetId, activeFloor, activeRoutes, accentHex = NORTH_WALK_BLUE) => {
        clearRoutes(scene);

        const allPaths = activeRoutes?.[targetId] || DEFAULT_NAVIGATION_DATA[activeFloor]?.[targetId];
        if (!allPaths) return;

        const renderer = rendererRef.current;
        const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1) : 1;

        const floorY = FLOOR_META[activeFloor]?.y ?? 0;
        const routeY = floorY + 12;
        const pathsArray = Array.isArray(allPaths[0]) ? allPaths : [allPaths];

        const routeRoot = new THREE.Group();
        routeRoot.name = 'active-route';

        const ribbonPalettes = [
            { edge: '#2a5680', center: '#3b82f6', ring: accentHex || NORTH_WALK_BLUE },
            { edge: '#0369a1', center: '#0ea5e9', ring: 0x0ea5e9 },
            { edge: '#5b21b6', center: '#8b5cf6', ring: 0x7c3aed },
        ];

        pathsArray.forEach((singlePath, index) => {
            const snapped2D = snapOrthogonalPath(singlePath);
            const rounded2D = roundPathCorners(snapped2D, 20, 6);
            const sampled2D = sampleUniformPath(rounded2D, 10);
            if (sampled2D.length < 2) return;

            const pal = ribbonPalettes[index % ribbonPalettes.length];
            const revealDurationSec = 1.6;

            // 1. Subtle ground shadow under ribbon
            const shadowRibbon = createRibbonGeometry(sampled2D, routeY - 1, 12.5, 36);
            if (shadowRibbon) {
                const shadowMat = new THREE.MeshBasicMaterial({
                    color: 0x0f172a,
                    transparent: true,
                    opacity: 0.16,
                    side: THREE.DoubleSide,
                    depthTest: false,
                    depthWrite: false,
                });
                const shadowMesh = new THREE.Mesh(shadowRibbon.geometry, shadowMat);
                shadowMesh.renderOrder = 9988;
                shadowMesh.geometry.setDrawRange(0, 0);
                shadowMesh.userData = {
                    isRibbonReveal: true,
                    segmentProgress: 0,
                    totalSegments: shadowRibbon.segmentCount,
                    revealSpeedPerSec: shadowRibbon.segmentCount / revealDurationSec,
                };
                routeRoot.add(shadowMesh);
            }

            // 2. Crisp white outer border casing
            const casingRibbon = createRibbonGeometry(sampled2D, routeY, 10.2, 36);
            if (casingRibbon) {
                const casingMat = new THREE.MeshBasicMaterial({
                    color: 0xffffff,
                    transparent: true,
                    opacity: 0.96,
                    side: THREE.DoubleSide,
                    depthTest: false,
                    depthWrite: false,
                });
                const casingMesh = new THREE.Mesh(casingRibbon.geometry, casingMat);
                casingMesh.renderOrder = 9991;
                casingMesh.geometry.setDrawRange(0, 0);
                casingMesh.userData = {
                    isRibbonReveal: true,
                    segmentProgress: 0,
                    totalSegments: casingRibbon.segmentCount,
                    revealSpeedPerSec: casingRibbon.segmentCount / revealDurationSec,
                };
                routeRoot.add(casingMesh);
            }

            // 3. Flowing directional chevron inner ribbon
            const coreRibbon = createRibbonGeometry(sampled2D, routeY + 0.5, 6.8, 34);
            if (coreRibbon) {
                const chevronTex = createChevronRibbonTexture(pal.edge, pal.center, maxAniso);
                const coreMat = new THREE.MeshBasicMaterial({
                    map: chevronTex,
                    transparent: true,
                    opacity: 0.98,
                    side: THREE.DoubleSide,
                    depthTest: false,
                    depthWrite: false,
                });
                const coreMesh = new THREE.Mesh(coreRibbon.geometry, coreMat);
                coreMesh.renderOrder = 9994;
                coreMesh.geometry.setDrawRange(0, 0);
                coreMesh.userData = {
                    isRibbonReveal: true,
                    isChevronFlow: true,
                    segmentProgress: 0,
                    totalSegments: coreRibbon.segmentCount,
                    revealSpeedPerSec: coreRibbon.segmentCount / revealDurationSec,
                };
                routeRoot.add(coreMesh);
            }

            // 4. Start origin cap (white outer circle + North Walk blue center)
            const startPt = sampled2D[0];
            const sx = startPt.x - OFFSET_X;
            const sz = startPt.y - OFFSET_Y;

            const startOuter = new THREE.Mesh(
                new THREE.CircleGeometry(11, 24),
                new THREE.MeshBasicMaterial({
                    color: 0xffffff,
                    side: THREE.DoubleSide,
                    depthTest: false,
                    depthWrite: false,
                })
            );
            startOuter.rotation.x = -Math.PI / 2;
            startOuter.position.set(sx, routeY + 0.8, sz);
            startOuter.renderOrder = 9996;
            routeRoot.add(startOuter);

            const startInner = new THREE.Mesh(
                new THREE.CircleGeometry(7, 24),
                new THREE.MeshBasicMaterial({
                    color: NORTH_WALK_BLUE,
                    side: THREE.DoubleSide,
                    depthTest: false,
                    depthWrite: false,
                })
            );
            startInner.rotation.x = -Math.PI / 2;
            startInner.position.set(sx, routeY + 1.0, sz);
            startInner.renderOrder = 9997;
            routeRoot.add(startInner);

            // Show crisp upright "START" badge on upper floors (1F / RF)
            if (index === 0 && activeFloor !== 'ground-floor' && routeStartTextureRef.current) {
                const startSprite = new THREE.Sprite(
                    new THREE.SpriteMaterial({
                        map: routeStartTextureRef.current,
                        transparent: true,
                        depthTest: false,
                        depthWrite: false,
                    })
                );
                startSprite.scale.set(78, 34, 1);
                startSprite.center.set(0.5, 0.0);
                startSprite.position.set(sx, routeY + 14, sz);
                startSprite.renderOrder = 10002;
                routeRoot.add(startSprite);
            }

            // 5. Destination directional arrowhead + double pulsing brand-colored arrival rings
            const endPt = sampled2D[sampled2D.length - 1];
            const prevPt = sampled2D[sampled2D.length - 2];
            const ex = endPt.x - OFFSET_X;
            const ez = endPt.y - OFFSET_Y;
            const endAngle = Math.atan2(endPt.y - prevPt.y, endPt.x - prevPt.x);

            const arrowOuter = createArrowheadMesh(ex, routeY + 1.0, ez, endAngle, 0xffffff, 1.35);
            arrowOuter.renderOrder = 9998;
            arrowOuter.visible = false;
            arrowOuter.userData = { isDestCap: true };
            routeRoot.add(arrowOuter);

            const arrowInner = createArrowheadMesh(ex, routeY + 1.3, ez, endAngle, pal.ring, 1.0);
            arrowInner.renderOrder = 9999;
            arrowInner.visible = false;
            arrowInner.userData = { isDestCap: true };
            routeRoot.add(arrowInner);

            [0, Math.PI / 2].forEach((offsetPhase) => {
                const ringGeo = new THREE.RingGeometry(11, 19, 32);
                const ringMat = new THREE.MeshBasicMaterial({
                    color: pal.ring,
                    side: THREE.DoubleSide,
                    transparent: true,
                    opacity: 0.85,
                    depthTest: false,
                    depthWrite: false,
                });
                const ringMesh = new THREE.Mesh(ringGeo, ringMat);
                ringMesh.rotation.x = -Math.PI / 2;
                ringMesh.position.set(ex, routeY + 0.6, ez);
                ringMesh.renderOrder = 9995;
                ringMesh.visible = false;
                ringMesh.userData = { isDestRing: true, phase: offsetPhase + index * 0.7 };
                routeRoot.add(ringMesh);
            });
        });

        scene.add(routeRoot);
    }, [clearRoutes]);

    const disposeFloorGroup = useCallback((scene, group) => {
        if (!group) return;
        const sharedTextures = new Set([
            shadowTextureRef.current,
            routeStartTextureRef.current,
            youAreHereTextureRef.current,
            ...serviceIconTexturesRef.current.values(),
        ]);

        group.traverse((obj) => {
            if (obj.isMesh || obj.isSprite || obj.isLineSegments || obj.isLine) {
                if (obj.geometry) obj.geometry.dispose();
                if (obj.material) {
                    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                    mats.forEach((m) => {
                        if (m.map && !sharedTextures.has(m.map)) {
                            m.map.dispose();
                        }
                        m.dispose();
                    });
                }
            }
        });
        scene.remove(group);
    }, []);

    // 1. Mount persistent WebGLRenderer, lights, camera, controls, and preload shared textures ONCE
    useEffect(() => {
        isUnmountingRef.current = false;
        const container = mountRef.current;
        const scene = sceneRef.current;
        scene.clear();

        const width = container.clientWidth || window.innerWidth;
        const height = container.clientHeight || window.innerHeight;

        scene.background = new THREE.Color(PALETTE.background);

        // Fit full slab width (~1625u projected) with clean left/right margins on all 16:9 screens
        const MIN_HALF_HEIGHT = 440;
        const MIN_HALF_WIDTH = 860;
        const getFrustumHalfHeight = (asp) => Math.max(MIN_HALF_HEIGHT, MIN_HALF_WIDTH / asp);

        const aspect = width / height;
        const d = getFrustumHalfHeight(aspect);
        const initialY = FLOOR_META[floorRef.current]?.y ?? 0;

        const camera = new THREE.OrthographicCamera(-d * aspect, d * aspect, d, -d, 1, 6000);
        camera.position.set(
            DEFAULT_CAM_OFFSET.x,
            initialY + DEFAULT_CAM_OFFSET.y,
            DEFAULT_CAM_OFFSET.z
        );
        camera.lookAt(0, initialY, 0);
        cameraRef.current = camera;

        const renderer = new THREE.WebGLRenderer({
            antialias: true,
            powerPreference: 'high-performance',
            failIfMajorPerformanceCaveat: false,
        });
        renderer.setSize(width, height);
        renderer.setPixelRatio(getRenderPixelRatio());
        renderer.outputColorSpace = THREE.SRGBColorSpace;

        renderer.domElement.style.position = 'absolute';
        renderer.domElement.style.top = '0';
        renderer.domElement.style.left = '0';
        renderer.domElement.style.width = '100%';
        renderer.domElement.style.height = '100%';
        container.appendChild(renderer.domElement);
        rendererRef.current = renderer;

        const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);

        routeStartTextureRef.current = createRouteStartTexture(maxAniso);
        shadowTextureRef.current = createDropShadowTexture();
        youAreHereTextureRef.current = createYouAreHereTexture(maxAniso);

        const iconTextures = serviceIconTexturesRef.current;

        // Preload all 9 auto-cropped North Walk blue service icon badge textures once
        ICON_NAMES.forEach((iconName) => {
            if (!iconTextures.has(iconName)) {
                const tex = createServiceIconBadgeTexture(iconName, maxAniso);
                iconTextures.set(iconName, tex);
            }
        });

        // Clean 3-point lighting for architectural boundary walls
        const hemiLight = new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 1.25);
        hemiLight.position.set(0, 1400, 0);
        scene.add(hemiLight);

        const keyLight = new THREE.DirectionalLight(0xfffaf2, 0.85);
        keyLight.position.set(-480, 1400, 760);
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.35);
        fillLight.position.set(700, 600, -700);
        scene.add(fillLight);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.12;
        controls.minPolarAngle = Math.PI / 10;
        controls.maxPolarAngle = Math.PI / 2.25;
        controls.minZoom = 0.55;
        controls.maxZoom = 2.4;
        controls.target.set(0, initialY, 0);
        controls.update();
        controlsRef.current = controls;

        const handleControlsStart = () => {
            cameraAnimRef.current.active = false;
        };
        controls.addEventListener('start', handleControlsStart);

        const handleResize = () => {
            if (!container || isUnmountingRef.current) return;
            const newWidth = container.clientWidth;
            const newHeight = container.clientHeight;
            if (newWidth === 0 || newHeight === 0) return;

            const newAspect = newWidth / newHeight;
            const newD = getFrustumHalfHeight(newAspect);

            camera.left = -newD * newAspect;
            camera.right = newD * newAspect;
            camera.top = newD;
            camera.bottom = -newD;
            camera.updateProjectionMatrix();

            renderer.setPixelRatio(getRenderPixelRatio());
            renderer.setSize(newWidth, newHeight);
        };

        const initResizeTimer = setTimeout(handleResize, 100);
        const onWindowResize = () => requestAnimationFrame(handleResize);
        window.addEventListener('resize', onWindowResize);

        // Distinguish quick tap from OrbitControls drag
        let downX = 0;
        let downY = 0;

        const handlePointerDown = (e) => {
            const pt = e.touches ? e.touches[0] : e;
            downX = pt.clientX;
            downY = pt.clientY;
        };

        const handlePointerUp = (e) => {
            if (!cameraRef.current || !mountRef.current) return;
            const pt = e.changedTouches ? e.changedTouches[0] : e;
            const dist = Math.hypot(pt.clientX - downX, pt.clientY - downY);
            if (dist > 8) return;

            const rect = mountRef.current.getBoundingClientRect();
            const mouse = new THREE.Vector2(
                ((pt.clientX - rect.left) / rect.width) * 2 - 1,
                -((pt.clientY - rect.top) / rect.height) * 2 + 1
            );

            const raycaster = new THREE.Raycaster();
            raycaster.setFromCamera(mouse, cameraRef.current);

            const visibleTargets = interactiveMeshesRef.current.filter((m) => {
                let p = m;
                while (p) {
                    if (p.visible === false) return false;
                    p = p.parent;
                }
                return true;
            });

            const activeFloor = floorRef.current;
            const activeTargets = [];
            const inactiveTargets = [];

            visibleTargets.forEach((m) => {
                if (m.userData?.floorKey === activeFloor) {
                    activeTargets.push(m);
                } else {
                    inactiveTargets.push(m);
                }
            });

            // 1. Always prioritize the active floor so faded upper/lower floors can NEVER steal clicks
            const activeHits = raycaster.intersectObjects(activeTargets, false);
            if (activeHits.length > 0) {
                const clickableUnitHit = activeHits.find((h) => {
                    const d = h.object.userData || {};
                    return d.isUnit && d.id && d.type !== 'empty' && d.type !== 'path';
                });
                if (clickableUnitHit) {
                    if (onMapClickRef.current) onMapClickRef.current(clickableUnitHit.object.userData.id);
                    return;
                }
                // Clicked empty corridor/slab on active floor -> deselect without falling through to faded floors
                if (onMapClickRef.current) onMapClickRef.current(null);
                return;
            }

            // 2. Only switch floors when clicking a non-overlapping area of an inactive floor
            const inactiveHits = raycaster.intersectObjects(inactiveTargets, false);
            if (inactiveHits.length > 0) {
                const hitFloor = inactiveHits[0].object.userData?.floorKey;
                if (hitFloor && hitFloor !== activeFloor && onFloorChangeRef.current) {
                    onFloorChangeRef.current(hitFloor);
                    return;
                }
            }

            if (onMapClickRef.current) onMapClickRef.current(null);
        };

        renderer.domElement.addEventListener('pointerdown', handlePointerDown);
        renderer.domElement.addEventListener('pointerup', handlePointerUp);

        let lastTime = performance.now();

        const animate = (now = performance.now()) => {
            if (isUnmountingRef.current) return;
            animationFrameRef.current = requestAnimationFrame(animate);
            const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
            lastTime = now;

            // 1. Smooth vertical floor scroll & store zoom easing
            const anim = cameraAnimRef.current;
            if (anim.active && controlsRef.current && cameraRef.current) {
                const ctrl = controlsRef.current;
                const cam = cameraRef.current;
                const ease = 0.11;

                const dy = (anim.targetY - ctrl.target.y) * ease;
                const dx = (anim.targetX - ctrl.target.x) * ease;
                const dz = (anim.targetZ - ctrl.target.z) * ease;

                ctrl.target.x += dx;
                ctrl.target.y += dy;
                ctrl.target.z += dz;

                if (anim.resetAngle) {
                    const desiredCamX = anim.targetX + DEFAULT_CAM_OFFSET.x;
                    const desiredCamY = anim.targetY + DEFAULT_CAM_OFFSET.y;
                    const desiredCamZ = anim.targetZ + DEFAULT_CAM_OFFSET.z;
                    cam.position.x += (desiredCamX - cam.position.x) * ease;
                    cam.position.y += (desiredCamY - cam.position.y) * ease;
                    cam.position.z += (desiredCamZ - cam.position.z) * ease;
                } else {
                    cam.position.x += dx;
                    cam.position.y += dy;
                    cam.position.z += dz;
                }

                const dzoom = (anim.targetZoom - cam.zoom) * ease;
                if (Math.abs(dzoom) > 0.0005) {
                    cam.zoom += dzoom;
                    cam.updateProjectionMatrix();
                }

                const posDone =
                    Math.abs(anim.targetY - ctrl.target.y) < 0.6 &&
                    Math.abs(anim.targetX - ctrl.target.x) < 0.6 &&
                    Math.abs(anim.targetZ - ctrl.target.z) < 0.6 &&
                    Math.abs(anim.targetZoom - cam.zoom) < 0.004;

                const angleDone =
                    !anim.resetAngle ||
                    (Math.abs(anim.targetX + DEFAULT_CAM_OFFSET.x - cam.position.x) < 1 &&
                        Math.abs(anim.targetY + DEFAULT_CAM_OFFSET.y - cam.position.y) < 1 &&
                        Math.abs(anim.targetZ + DEFAULT_CAM_OFFSET.z - cam.position.z) < 1);

                if (posDone && angleDone) {
                    const snapDy = anim.targetY - ctrl.target.y;
                    const snapDx = anim.targetX - ctrl.target.x;
                    const snapDz = anim.targetZ - ctrl.target.z;
                    ctrl.target.set(anim.targetX, anim.targetY, anim.targetZ);
                    if (anim.resetAngle) {
                        cam.position.set(
                            anim.targetX + DEFAULT_CAM_OFFSET.x,
                            anim.targetY + DEFAULT_CAM_OFFSET.y,
                            anim.targetZ + DEFAULT_CAM_OFFSET.z
                        );
                    } else {
                        cam.position.x += snapDx;
                        cam.position.y += snapDy;
                        cam.position.z += snapDz;
                    }
                    cam.zoom = anim.targetZoom;
                    cam.updateProjectionMatrix();
                    anim.active = false;
                    anim.resetAngle = false;
                }
            }

            if (controlsRef.current) controlsRef.current.update();

            // 1b. Smoothly animate navigation dimming opacity on the active floor
            const activeUnits = floorUnitsRef.current[floorRef.current] || [];
            activeUnits.forEach((unit) => {
                const diff = unit.dimTarget - unit.dimCurrent;
                if (Math.abs(diff) < 0.004) {
                    if (unit.dimCurrent === unit.dimTarget) return;
                    unit.dimCurrent = unit.dimTarget;
                } else {
                    unit.dimCurrent += diff * 0.12;
                }

                const v = unit.dimCurrent;
                const isTransparent = v < 0.99;
                const { floorPadMesh, wallMesh, badgeSprite } = unit;

                floorPadMesh.material.opacity = v;
                if (floorPadMesh.material.transparent !== isTransparent) {
                    floorPadMesh.material.transparent = isTransparent;
                    floorPadMesh.material.depthWrite = !isTransparent;
                    floorPadMesh.material.needsUpdate = true;
                }

                if (wallMesh) {
                    wallMesh.material.opacity = v;
                    if (wallMesh.material.transparent !== isTransparent) {
                        wallMesh.material.transparent = isTransparent;
                        wallMesh.material.depthWrite = !isTransparent;
                        wallMesh.material.needsUpdate = true;
                    }
                    wallMesh.children.forEach((child) => {
                        if (child.isLineSegments && child.material) {
                            child.material.opacity = (child.userData?.baseOpacity ?? 0.16) * v;
                        }
                    });
                }

                if (badgeSprite && badgeSprite.material) {
                    badgeSprite.material.opacity = v;
                }
            });

            // 2. Animate active 3D chevron ribbon (calm, frame-rate independent draw-in + flow + arrival rings)
            const routeRoot = scene.getObjectByName('active-route');
            if (routeRoot) {
                let anyRevealed = false;
                routeRoot.children.forEach((obj) => {
                    const data = obj.userData;
                    if (data?.isRibbonReveal) {
                        if (data.segmentProgress < data.totalSegments) {
                            data.segmentProgress = Math.min(
                                data.totalSegments,
                                data.segmentProgress + data.revealSpeedPerSec * dt
                            );
                            obj.geometry.setDrawRange(0, Math.floor(data.segmentProgress) * 6);
                        }
                        if (data.segmentProgress >= data.totalSegments) {
                            anyRevealed = true;
                        }
                    }
                    if (data?.isChevronFlow && obj.material?.map) {
                        obj.material.map.offset.x -= 0.45 * dt;
                    }
                });

                routeRoot.children.forEach((obj) => {
                    const data = obj.userData;
                    if (data?.isDestCap) {
                        obj.visible = anyRevealed;
                    } else if (data?.isDestRing && obj.material) {
                        obj.visible = anyRevealed;
                        if (anyRevealed) {
                            data.phase = (data.phase + 1.1 * dt) % Math.PI;
                            const t = data.phase / Math.PI;
                            const s = 0.9 + t * 1.35;
                            obj.scale.set(s, s, 1);
                            obj.material.opacity = Math.max(0, 0.85 * (1 - t));
                        }
                    }
                });
            }

            // Gentle pulse on Ground Floor "YOU ARE HERE" ring
            const gfGroup = floorGroupsRef.current['ground-floor'];
            const pulseRing = gfGroup?.getObjectByName('you-are-here-pulse');
            if (pulseRing && pulseRing.material) {
                pulseRing.userData.phase = (pulseRing.userData.phase + 1.1 * dt) % Math.PI;
                const t = pulseRing.userData.phase / Math.PI;
                const s = 1 + t * 1.4;
                pulseRing.scale.set(s, s, 1);
                pulseRing.material.opacity = Math.max(0, 0.65 * (1 - t));
            }

            cameraRef.current.updateMatrixWorld();
            renderer.render(scene, cameraRef.current);
        };

        animate();

        return () => {
            isUnmountingRef.current = true;
            clearTimeout(initResizeTimer);
            window.removeEventListener('resize', onWindowResize);
            controls.removeEventListener('start', handleControlsStart);
            renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
            renderer.domElement.removeEventListener('pointerup', handlePointerUp);

            if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);

            clearRoutes(scene);
            FLOOR_ORDER.forEach((fKey) => {
                disposeFloorGroup(scene, floorGroupsRef.current[fKey]);
            });
            floorGroupsRef.current = {};
            floorUnitsRef.current = {};
            interactiveMeshesRef.current = [];

            if (routeStartTextureRef.current) {
                routeStartTextureRef.current.dispose();
                routeStartTextureRef.current = null;
            }
            if (shadowTextureRef.current) {
                shadowTextureRef.current.dispose();
                shadowTextureRef.current = null;
            }
            if (youAreHereTextureRef.current) {
                youAreHereTextureRef.current.dispose();
                youAreHereTextureRef.current = null;
            }
            iconTextures.forEach((tex) => tex.dispose());
            iconTextures.clear();

            scene.clear();
            renderer.dispose();
            controls.dispose();
            rendererRef.current = null;

            if (container) container.innerHTML = '';
        };
    }, [clearRoutes, disposeFloorGroup]);

    // 2. Build all 3 stacked 3D floors ONCE whenever floorPayloads changes (all icons & labels locked in WebGL!)
    useEffect(() => {
        const scene = sceneRef.current;
        const renderer = rendererRef.current;
        if (!scene || !renderer || isUnmountingRef.current) return;

        if (!floorPayloads || Object.keys(floorPayloads).length === 0) return;

        const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);

        FLOOR_ORDER.forEach((fKey) => {
            disposeFloorGroup(scene, floorGroupsRef.current[fKey]);
        });
        floorGroupsRef.current = {};
        floorUnitsRef.current = {};
        const allInteractive = [];

        FLOOR_ORDER.forEach((fKey) => {
            const payload = floorPayloads[fKey];
            const geojson = payload?.geojson;
            if (!geojson?.features?.length) return;

            const meta = FLOOR_META[fKey];
            const group = new THREE.Group();
            group.name = `floor-${fKey}`;
            group.position.y = meta.y;

            const unitRecords = [];

            const bounds = computeFloorBounds(geojson.features);
            const padX = 24;
            const padY = 20;
            const slabW = (bounds.maxX - bounds.minX) + padX * 2;
            const slabH = (bounds.maxY - bounds.minY) + padY * 2;
            const slabX = bounds.minX - OFFSET_X - padX;
            const slabY = bounds.minY - OFFSET_Y - padY;

            // A. Soft floating drop shadow beneath each floor plate
            const shadowGeo = new THREE.PlaneGeometry(slabW + 130, slabH + 110);
            const shadowMat = new THREE.MeshBasicMaterial({
                map: shadowTextureRef.current,
                transparent: true,
                opacity: 0.22,
                depthWrite: false,
            });
            const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
            shadowMesh.rotation.x = -Math.PI / 2;
            shadowMesh.position.set(slabX + slabW / 2, -19, slabY + slabH / 2 + 12);
            shadowMesh.userData = { isShadowPlane: true };
            group.add(shadowMesh);

            // B. Thin architectural floor plate (y = -14 to 0)
            const slabThickness = 14;
            const slabShape = createRoundedRectShape(slabX, slabY, slabW, slabH, 16);
            const slabGeo = new THREE.ExtrudeGeometry(slabShape, {
                depth: slabThickness,
                bevelEnabled: false,
            });
            const slabTopMat = new THREE.MeshLambertMaterial({ color: PALETTE.slabTop });
            const slabSideMat = new THREE.MeshLambertMaterial({ color: PALETTE.slabSide });
            const slabMesh = new THREE.Mesh(slabGeo, [slabTopMat, slabSideMat]);
            slabMesh.rotation.x = Math.PI / 2;
            slabMesh.position.y = 0;
            slabMesh.userData = { floorKey: fKey, isSlab: true };
            group.add(slabMesh);
            allInteractive.push(slabMesh);

            const slabEdges = new THREE.LineSegments(
                new THREE.EdgesGeometry(slabGeo, 35),
                new THREE.LineBasicMaterial({
                    color: 0x94a3b8,
                    transparent: true,
                    opacity: 0.35,
                })
            );
            slabEdges.userData = { baseOpacity: 0.35 };
            slabMesh.add(slabEdges);

            // C. Upright North Walk blue (#3A6A95) GF / 1F / RF floor badge (WebGL Sprite — zero bounce, zero lag)
            const tagTex = createFloorPlaqueTexture(meta.code, meta.label, maxAniso);
            const tagMat = new THREE.SpriteMaterial({
                map: tagTex,
                transparent: true,
                depthWrite: false,
            });
            const tagSprite = new THREE.Sprite(tagMat);
            tagSprite.scale.set(170, 74, 1);
            tagSprite.center.set(0.5, 0.2);
            tagSprite.position.set(slabX + 90, 26, slabY - 26);
            tagSprite.renderOrder = 30;
            tagSprite.userData = { floorKey: fKey, isFloorTag: true };
            group.add(tagSprite);
            allInteractive.push(tagSprite);

            // D. Render corridors, brand-colored boundary walls, and floor-locked store/service badges
            geojson.features.forEach((feature) => {
                const props = feature.properties;
                const coords = feature.geometry?.coordinates?.[0];
                if (!coords || coords.length < 3) return;

                const idLower = (props.id || '').toLowerCase();
                if (idLower === 'wall' || idLower === 'rf_wall' || props.type === 'wall') {
                    return;
                }

                const pts = extractPolygonPoints(coords);
                const shape = createShapeFromPoints(pts);
                if (!shape) return;

                if (props.type === 'path') {
                    const pathGeo = new THREE.ShapeGeometry(shape);
                    const pathMat = new THREE.MeshLambertMaterial({
                        color: PALETTE.corridorTop,
                        side: THREE.DoubleSide,
                    });
                    const pathMesh = new THREE.Mesh(pathGeo, pathMat);
                    pathMesh.rotation.x = Math.PI / 2;
                    pathMesh.position.y = 1.2;
                    pathMesh.userData = { ...props, floorKey: fKey, isPath: true };
                    group.add(pathMesh);
                    allInteractive.push(pathMesh);
                    return;
                }

                const style = getUnitStyle(props, fKey);

                // 1) Flat brand-tinted interior floor pad
                const floorPadGeo = new THREE.ShapeGeometry(shape);
                const floorPadMat = new THREE.MeshLambertMaterial({
                    color: style.fill,
                    side: THREE.DoubleSide,
                    polygonOffset: true,
                    polygonOffsetFactor: -1,
                    polygonOffsetUnits: -1,
                });
                const floorPadMesh = new THREE.Mesh(floorPadGeo, floorPadMat);
                floorPadMesh.rotation.x = Math.PI / 2;
                floorPadMesh.position.y = 2.6;
                floorPadMesh.userData = { ...props, floorKey: fKey, isUnit: true };
                group.add(floorPadMesh);
                allInteractive.push(floorPadMesh);

                // 2) Hollow raised 3D perimeter boundary walls in the shop's brand color
                const wallGeo = createBoundaryWallsGeometry(pts, style.height, style.thickness);
                let wallMesh = null;
                if (wallGeo) {
                    const wallMat = new THREE.MeshLambertMaterial({ color: style.wall });
                    wallMesh = new THREE.Mesh(wallGeo, wallMat);
                    wallMesh.position.y = 2.6;
                    wallMesh.userData = { ...props, floorKey: fKey, isUnit: true };

                    const wallEdges = new THREE.LineSegments(
                        new THREE.EdgesGeometry(wallGeo, 35),
                        new THREE.LineBasicMaterial({
                            color: 0x0f172a,
                            transparent: true,
                            opacity: 0.16,
                        })
                    );
                    wallEdges.userData = { baseOpacity: 0.16 };
                    wallMesh.add(wallEdges);

                    group.add(wallMesh);
                    allInteractive.push(wallMesh);
                }

                let badgeSprite = null;

                // Compute unit center and dimensions in floor-local X/Z coordinates
                const tempBox = new THREE.Box2();
                pts.forEach((pt) => tempBox.expandByPoint(pt));
                const polyW = tempBox.max.x - tempBox.min.x;
                const polyH = tempBox.max.y - tempBox.min.y;
                const centerX = (tempBox.min.x + tempBox.max.x) / 2;
                const centerZ = (tempBox.min.y + tempBox.max.y) / 2;

                // 3) Upright WebGL store logo + name badge (crisp, zero bounce, zero DOM lag!)
                if (
                    props.type === 'retail' ||
                    props.type === 'food' ||
                    props.type === 'fun' ||
                    props.type === 'banking'
                ) {
                    if (!(fKey === 'first-floor' && idLower.includes('e-shop'))) {
                        const logoSrc = props.logo_url || `/assets/logos/${props.id.replace(/-[0-9]$/, '')}.png`;
                        const plaqueTex = createStorePlaqueTexture(props.name, logoSrc, style.badge, maxAniso);

                        const badgeSize = Math.min(
                            Math.max(76, Math.min(polyW * 0.9, polyH * 0.65)),
                            108
                        );
                        const spriteMat = new THREE.SpriteMaterial({
                            map: plaqueTex,
                            transparent: true,
                            depthTest: false,
                            depthWrite: false,
                        });
                        const storeSprite = new THREE.Sprite(spriteMat);
                        storeSprite.scale.set(badgeSize, badgeSize, 1);
                        storeSprite.center.set(0.5, 0.12);
                        storeSprite.position.set(centerX, style.height + 2, centerZ);
                        storeSprite.renderOrder = 60;
                        storeSprite.userData = {
                            ...props,
                            floorKey: fKey,
                            isUnit: true,
                            isFloorOverlay: true,
                        };
                        group.add(storeSprite);
                        allInteractive.push(storeSprite);
                        badgeSprite = storeSprite;
                    }
                } else if (props.icon) {
                    // 4) Upright North Walk official blue (#3A6A95) service icon badge
                    const iconName =
                        props.icon === 'lift' ? 'elevator' :
                        props.icon === 'stair' ? 'stairs' :
                        props.icon;

                    let iconTex = serviceIconTexturesRef.current.get(iconName);
                    if (!iconTex) {
                        iconTex = createServiceIconBadgeTexture(iconName, maxAniso);
                        serviceIconTexturesRef.current.set(iconName, iconTex);
                    }

                    const iconSize = 42;
                    const iconMat = new THREE.SpriteMaterial({
                        map: iconTex,
                        transparent: true,
                        depthTest: false,
                        depthWrite: false,
                    });
                    const iconSprite = new THREE.Sprite(iconMat);
                    iconSprite.scale.set(iconSize, iconSize, 1);
                    iconSprite.center.set(0.5, 0.15);
                    iconSprite.position.set(centerX, style.height + 2, centerZ);
                    iconSprite.renderOrder = 55;
                    iconSprite.userData = {
                        ...props,
                        floorKey: fKey,
                        isUnit: true,
                        isFloorOverlay: true,
                    };
                    group.add(iconSprite);
                    allInteractive.push(iconSprite);
                    badgeSprite = iconSprite;
                }

                unitRecords.push({
                    id: props.id,
                    floorPadMesh,
                    wallMesh,
                    badgeSprite,
                    centerX,
                    centerZ,
                    baseWallColor: style.wall,
                    baseFillColor: style.fill,
                    height: style.height,
                    dimCurrent: 1.0,
                    dimTarget: 1.0,
                });
            });

            // E. Ground Floor "YOU ARE HERE" upright WebGL badge
            if (fKey === 'ground-floor') {
                const yahX = 1430 - OFFSET_X;
                const yahZ = 766 - OFFSET_Y;

                const yahMat = new THREE.SpriteMaterial({
                    map: youAreHereTextureRef.current,
                    transparent: true,
                    depthTest: false,
                    depthWrite: false,
                });
                const yahSprite = new THREE.Sprite(yahMat);
                yahSprite.scale.set(148, 56, 1);
                yahSprite.center.set(0.5, 0.15);
                yahSprite.position.set(yahX, 12, yahZ);
                yahSprite.renderOrder = 70;
                yahSprite.userData = { isFloorOverlay: true };
                group.add(yahSprite);

                const pulseGeo = new THREE.RingGeometry(10, 18, 32);
                const pulseMat = new THREE.MeshBasicMaterial({
                    color: NORTH_WALK_BLUE,
                    transparent: true,
                    opacity: 0.65,
                    depthWrite: false,
                    side: THREE.DoubleSide,
                });
                const pulseMesh = new THREE.Mesh(pulseGeo, pulseMat);
                pulseMesh.name = 'you-are-here-pulse';
                pulseMesh.rotation.x = -Math.PI / 2;
                pulseMesh.position.set(1340 - OFFSET_X, 4.8, 722 - OFFSET_Y);
                pulseMesh.renderOrder = 35;
                pulseMesh.userData = { isFloorOverlay: true, phase: 0 };
                group.add(pulseMesh);
            }

            // Apply initial active/inactive state immediately (instant opaque colors!)
            const isActive = fKey === floorRef.current;
            const startOpacity = isActive ? 1.0 : (viewModeRef.current === 'stacked' ? 0.18 : 0.0);
            applyFloorVisibilityAndOpacity(group, startOpacity);

            scene.add(group);
            floorGroupsRef.current[fKey] = group;
            floorUnitsRef.current[fKey] = unitRecords;
        });

        interactiveMeshesRef.current = allInteractive;
    }, [floorPayloads, disposeFloorGroup]);

    // 3. Instant vivid brand boundaries on floor switch + smooth vertical camera scroll
    useEffect(() => {
        const meta = FLOOR_META[floor] || FLOOR_META['ground-floor'];

        FLOOR_ORDER.forEach((fKey) => {
            const grp = floorGroupsRef.current[fKey];
            if (!grp) return;
            const isActive = fKey === floor;
            const targetOpacity = isActive ? 1.0 : (viewMode === 'stacked' ? 0.18 : 0.0);
            applyFloorVisibilityAndOpacity(grp, targetOpacity);
            (floorUnitsRef.current[fKey] || []).forEach((u) => {
                u.dimCurrent = 1.0;
                u.dimTarget = 1.0;
            });
        });

        cameraAnimRef.current = {
            active: true,
            targetX: 0,
            targetY: meta.y,
            targetZ: 0,
            targetZoom: viewMode === 'single' ? 1.12 : 1.0,
            resetAngle: false,
        };
    }, [floor, viewMode]);

    // 4. Highlight selected unit, smooth-zoom to clicked store, smoothly dim other units during navigation, and draw/clear route
    useEffect(() => {
        const scene = sceneRef.current;
        const activeRoutes =
            floorPayloads?.[floor]?.routes || routes || DEFAULT_NAVIGATION_DATA[floor];
        const hasActiveRoute = Boolean(showRoute && selectedId && activeRoutes?.[selectedId]);
        let selectedUnit = null;

        FLOOR_ORDER.forEach((fKey) => {
            const units = floorUnitsRef.current[fKey] || [];
            const isActiveFloor = fKey === floor;

            units.forEach((unit) => {
                const isSelected = isActiveFloor && unit.id === selectedId;
                const shouldDim = isActiveFloor && hasActiveRoute && !isSelected;
                const { floorPadMesh, wallMesh, baseWallColor, baseFillColor } = unit;

                if (isSelected) {
                    selectedUnit = unit;
                    floorPadMesh.material.color.setHex(baseWallColor);
                    floorPadMesh.material.emissive.setHex(baseWallColor);
                    floorPadMesh.material.emissiveIntensity = 0.25;
                    if (wallMesh) {
                        wallMesh.material.color.setHex(baseWallColor);
                        wallMesh.material.emissive.setHex(baseWallColor);
                        wallMesh.material.emissiveIntensity = 0.42;
                        wallMesh.scale.y = 1.4;
                    }
                } else {
                    floorPadMesh.material.color.setHex(baseFillColor);
                    floorPadMesh.material.emissive.setHex(0x000000);
                    floorPadMesh.material.emissiveIntensity = 0;
                    if (wallMesh) {
                        wallMesh.material.color.setHex(baseWallColor);
                        wallMesh.material.emissive.setHex(0x000000);
                        wallMesh.material.emissiveIntensity = 0;
                        wallMesh.scale.y = 1.0;
                    }
                }

                // Set target opacity so animate() smoothly eases dimming/restoring on the active floor
                if (isActiveFloor) {
                    unit.dimTarget = shouldDim ? 0.22 : 1.0;
                }
            });
        });

        // Smoothly zoom in on clicked store; when navigation opens, frame the active route closely instead of shrinking back out
        const meta = FLOOR_META[floor] || FLOOR_META['ground-floor'];
        if (hasActiveRoute) {
            const rawRoute = activeRoutes[selectedId];
            const routePaths = Array.isArray(rawRoute?.[0]) ? rawRoute : [rawRoute];
            let rMinX = Infinity;
            let rMaxX = -Infinity;
            let rMinZ = Infinity;
            let rMaxZ = -Infinity;

            routePaths.forEach((path) => {
                (path || []).forEach((pt) => {
                    const rx = pt.x - OFFSET_X;
                    const rz = pt.y - OFFSET_Y;
                    if (rx < rMinX) rMinX = rx;
                    if (rx > rMaxX) rMaxX = rx;
                    if (rz < rMinZ) rMinZ = rz;
                    if (rz > rMaxZ) rMaxZ = rz;
                });
            });

            if (selectedUnit) {
                rMinX = Math.min(rMinX, selectedUnit.centerX - 80);
                rMaxX = Math.max(rMaxX, selectedUnit.centerX + 80);
                rMinZ = Math.min(rMinZ, selectedUnit.centerZ - 80);
                rMaxZ = Math.max(rMaxZ, selectedUnit.centerZ + 80);
            }

            if (Number.isFinite(rMinX)) {
                const cam = cameraRef.current;
                const frustumW = cam ? (cam.right - cam.left) : 1480;
                const frustumH = cam ? (cam.top - cam.bottom) : 900;
                const spanX = Math.max(rMaxX - rMinX + 260, 420);
                const spanZ = Math.max(rMaxZ - rMinZ + 220, 300);
                const fitZoom = Math.min((frustumW * 0.88) / spanX, (frustumH * 0.78) / spanZ);
                const routeZoom = Math.min(1.38, Math.max(1.16, fitZoom));

                const midX = Math.max(-280, Math.min(280, (rMinX + rMaxX) / 2));
                const midZ = Math.max(-140, Math.min(140, (rMinZ + rMaxZ) / 2));

                cameraAnimRef.current = {
                    active: true,
                    targetX: midX,
                    targetY: meta.y,
                    targetZ: midZ,
                    targetZoom: routeZoom,
                    resetAngle: false,
                };
            }
        } else if (selectedUnit) {
            cameraAnimRef.current = {
                active: true,
                targetX: selectedUnit.centerX,
                targetY: meta.y,
                targetZ: selectedUnit.centerZ,
                targetZoom: 1.42,
                resetAngle: false,
            };
        } else {
            cameraAnimRef.current = {
                active: true,
                targetX: 0,
                targetY: meta.y,
                targetZ: 0,
                targetZoom: viewMode === 'single' ? 1.12 : 1.0,
                resetAngle: false,
            };
        }

        if (hasActiveRoute) {
            drawDynamicRoute(
                scene,
                selectedId,
                floor,
                activeRoutes,
                selectedUnit?.baseWallColor ?? NORTH_WALK_BLUE
            );
        } else {
            clearRoutes(scene);
        }
    }, [selectedId, showRoute, floor, viewMode, routes, floorPayloads, drawDynamicRoute, clearRoutes]);

    // Compact walking-time & floor cue pill while navigation is active
    const wayfindingSummary = useMemo(() => {
        if (!showRoute || !selectedId) return null;
        const activeRoutes =
            floorPayloads?.[floor]?.routes || routes || DEFAULT_NAVIGATION_DATA[floor];
        const rawRoute = activeRoutes?.[selectedId];
        if (!rawRoute) return null;

        const firstPath = Array.isArray(rawRoute[0]) ? rawRoute[0] : rawRoute;
        const snapped = snapOrthogonalPath(firstPath);
        const totalUnits = computePathLength(snapped);
        const meters = Math.max(10, Math.round(totalUnits / 16));
        const walkMins = Math.max(1, Math.round(meters / 65));

        const rawId = selectedId.toLowerCase();
        const brand = BRAND_COLORS[rawId] || BRAND_COLORS[rawId.replace(/-[0-9]$/, '')];
        const dotColor = brand?.badge || NORTH_WALK_BLUE_HEX;

        const floorHint =
            floor === 'ground-floor'
                ? 'Ground Floor'
                : floor === 'first-floor'
                    ? 'Take Escalator to First Floor'
                    : 'Take Escalator to Restaurant Floor';

        return {
            dotColor,
            floorHint,
            detail: `~${walkMins} min walk · ${meters}m`,
        };
    }, [showRoute, selectedId, floor, floorPayloads, routes]);

    const resetCamera = useCallback(() => {
        const meta = FLOOR_META[floorRef.current] || FLOOR_META['ground-floor'];
        cameraAnimRef.current = {
            active: true,
            targetX: 0,
            targetY: meta.y,
            targetZ: 0,
            targetZoom: viewModeRef.current === 'single' ? 1.12 : 1.0,
            resetAngle: true,
        };
    }, []);

    const adjustZoom = useCallback((factor) => {
        const cam = cameraRef.current;
        if (!cam) return;
        const nextZoom = Math.min(2.4, Math.max(0.55, cam.zoom * factor));
        const ctrl = controlsRef.current;
        cameraAnimRef.current = {
            active: true,
            targetX: ctrl ? ctrl.target.x : 0,
            targetY: ctrl ? ctrl.target.y : (FLOOR_META[floorRef.current]?.y ?? 0),
            targetZ: ctrl ? ctrl.target.z : 0,
            targetZoom: nextZoom,
            resetAngle: false,
        };
    }, []);

    useEffect(() => {
        if (resetSignal > 0) {
            const t = setTimeout(() => setViewMode('stacked'), 0);
            cameraAnimRef.current = {
                active: true,
                targetX: 0,
                targetY: FLOOR_META['ground-floor'].y,
                targetZ: 0,
                targetZoom: 1.0,
                resetAngle: true,
            };
            return () => clearTimeout(t);
        }
    }, [resetSignal]);

    return (
        <section className="map-section" style={{ position: 'relative', width: '100%', height: '100%' }}>
            <div
                ref={mountRef}
                className="canvas-container"
                style={{ width: '100%', height: '100%', position: 'relative' }}
            />

            <div className="map-controls-top-left">
                <button type="button" onClick={resetCamera} className="reset-view-btn">
                    RESET VIEW
                </button>
                <div className="map-zoom-group" aria-label="Map zoom controls">
                    <button
                        type="button"
                        className="map-icon-btn"
                        onClick={() => adjustZoom(1.25)}
                        aria-label="Zoom in"
                        title="Zoom In"
                    >
                        +
                    </button>
                    <button
                        type="button"
                        className="map-icon-btn"
                        onClick={() => adjustZoom(0.8)}
                        aria-label="Zoom out"
                        title="Zoom Out"
                    >
                        −
                    </button>
                </div>
            </div>

            {wayfindingSummary && (
                <div className="wayfinding-pill" role="status" aria-live="polite">
                    <span
                        className="wayfinding-pill-dot"
                        style={{ backgroundColor: wayfindingSummary.dotColor }}
                    />
                    <span className="wayfinding-pill-floor">{wayfindingSummary.floorHint}</span>
                    <span className="wayfinding-pill-sep">·</span>
                    <span className="wayfinding-pill-meta">{wayfindingSummary.detail}</span>
                </div>
            )}

            <button
                type="button"
                className={`view-mode-toggle-btn ${viewMode === 'single' ? 'is-single' : ''}`}
                onClick={() => setViewMode((m) => (m === 'stacked' ? 'single' : 'stacked'))}
                title={viewMode === 'stacked' ? 'Focus active floor' : 'Show all 3 floors stacked'}
            >
                <span className="view-mode-icon">{viewMode === 'stacked' ? '⤢' : '☰'}</span>
                <span>{viewMode === 'stacked' ? 'FOCUS FLOOR' : 'ALL FLOORS'}</span>
            </button>
        </section>
    );
};

export default FloorMap;
