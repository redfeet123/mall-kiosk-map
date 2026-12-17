import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer';
import { getRenderPixelRatio } from '../utils/kioskScale';
import { DEFAULT_NAVIGATION_DATA } from '../data/defaultNavigation';
import { fetchFloorData } from '../services/mapService';
import { snapOrthogonalPath, sampleUniformPath } from '../utils/routeGeometry';

const OFFSET_X = 960;
const OFFSET_Y = 540;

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

const FloorMap = ({ floor, floorData, routes, selectedId, onMapClick, showRoute, resetSignal }) => {
    const mountRef = useRef(null);
    const sceneRef = useRef(new THREE.Scene());
    const floorGroupRef = useRef(null);
    const rendererRef = useRef(null);
    const cameraRef = useRef(null);
    const objectsRef = useRef([]);
    const controlsRef = useRef(null);
    const labelRendererRef = useRef(null);
    const circleTextureRef = useRef(null);
    const iconTexturesRef = useRef(new Map());
    const onMapClickRef = useRef(onMapClick);
    const floorRef = useRef(floor);
    const animationFrameRef = useRef(null);
    const isUnmountingRef = useRef(false);

    useEffect(() => {
        onMapClickRef.current = onMapClick;
    }, [onMapClick]);

    useEffect(() => {
        floorRef.current = floor;
    }, [floor]);

    const getCircleTexture = () => {
        if (!circleTextureRef.current && !isUnmountingRef.current) {
            const canvas = document.createElement('canvas');
            canvas.width = 64;
            canvas.height = 64;
            const ctx = canvas.getContext('2d');
            ctx.beginPath();
            ctx.arc(32, 32, 30, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
            circleTextureRef.current = new THREE.CanvasTexture(canvas);
        }
        return circleTextureRef.current;
    };

    const getIconTexture = (iconName) => {
        const cache = iconTexturesRef.current;
        if (!cache.has(iconName)) {
            const loader = new THREE.TextureLoader();
            const tex = loader.load(`/assets/icons/${iconName}.svg`, () => {
                if (!isUnmountingRef.current && rendererRef.current && cameraRef.current) {
                    rendererRef.current.render(sceneRef.current, cameraRef.current);
                }
            });
            cache.set(iconName, tex);
        }
        return cache.get(iconName);
    };

    const clearRoutes = (scene) => {
        const oldRoutes = scene.children.filter(obj => obj.name === "active-route");
        oldRoutes.forEach(route => {
            if (route.geometry) route.geometry.dispose();
            if (route.material) {
                if (route.material.map && route.material.map !== circleTextureRef.current) {
                    route.material.map.dispose();
                }
                route.material.dispose();
            }
            scene.remove(route);
        });
    };

    const drawDynamicRoute = (scene, targetId, activeFloor, activeRoutes) => {
        clearRoutes(scene);

        const allPaths = activeRoutes?.[targetId] || DEFAULT_NAVIGATION_DATA[activeFloor]?.[targetId];
        if (!allPaths) return;

        const pathsArray = Array.isArray(allPaths[0]) ? allPaths : [allPaths];

        pathsArray.forEach((singlePath, index) => {
            const snapped2D = snapOrthogonalPath(singlePath);
            const sampled2D = sampleUniformPath(snapped2D, 18);
            const straightPoints = sampled2D.map(p => new THREE.Vector3(p.x - OFFSET_X, 5, p.y - OFFSET_Y));

            const geometry = new THREE.BufferGeometry().setFromPoints(straightPoints);
            const colors = [0x000000, 0x1e40af, 0x7c3aed];
            const routeColor = colors[index % colors.length];

            const material = new THREE.PointsMaterial({
                color: routeColor,
                size: 10,
                map: getCircleTexture(),
                transparent: true,
                alphaTest: 0.1,
                sizeAttenuation: true,
                depthWrite: false
            });

            const route = new THREE.Points(geometry, material);
            route.name = "active-route";
            route.renderOrder = 9999;

            route.userData = {
                targetId,
                routeIndex: index,
                currentPoint: 0,
                totalPoints: straightPoints.length,
                drawSpeed: 0.2,
                isFullyDrawn: false,
                glowOffset: 0,
                isGlowDone: false
            };

            route.geometry.setDrawRange(0, 0);
            scene.add(route);
        });
    };

    // 1. Mount persistent WebGLRenderer, CSS2DRenderer, camera, controls, and preload all icon textures ONCE
    useEffect(() => {
        isUnmountingRef.current = false;
        const container = mountRef.current;
        const scene = sceneRef.current;
        scene.clear();

        // Preload all 9 facility SVG textures once so switching floors never reloads or blinks them
        ICON_NAMES.forEach((name) => getIconTexture(name));

        const width = container.clientWidth || window.innerWidth;
        const height = container.clientHeight || window.innerHeight;

        scene.background = new THREE.Color(0xffffff);

        const MIN_HALF_HEIGHT = 450;
        const MIN_HALF_WIDTH = 690;
        const getFrustumHalfHeight = (asp) => Math.max(MIN_HALF_HEIGHT, MIN_HALF_WIDTH / asp);

        const aspect = width / height;
        const d = getFrustumHalfHeight(aspect);
        const camera = new THREE.OrthographicCamera(-d * aspect, d * aspect, d, -d, 1, 5000);
        camera.position.set(800, 500, 800);
        camera.lookAt(0, 0, 0);
        cameraRef.current = camera;

        const renderer = new THREE.WebGLRenderer({
            antialias: true,
            precision: "lowp",
            powerPreference: "high-performance",
            failIfMajorPerformanceCaveat: false
        });
        renderer.setSize(width, height);
        renderer.setPixelRatio(getRenderPixelRatio());

        renderer.domElement.style.position = 'absolute';
        renderer.domElement.style.top = '0';
        renderer.domElement.style.left = '0';
        renderer.domElement.style.width = '100%';
        renderer.domElement.style.height = '100%';
        container.appendChild(renderer.domElement);
        rendererRef.current = renderer;

        const labelRenderer = new CSS2DRenderer();
        labelRenderer.setSize(width, height);
        labelRenderer.domElement.style.position = 'absolute';
        labelRenderer.domElement.style.top = '0';
        labelRenderer.domElement.style.left = '0';
        labelRenderer.domElement.style.width = '100%';
        labelRenderer.domElement.style.height = '100%';
        labelRenderer.domElement.style.pointerEvents = 'none';
        labelRenderer.domElement.classList.add('css2d-overlay');
        container.appendChild(labelRenderer.domElement);
        labelRendererRef.current = labelRenderer;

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
            labelRenderer.setSize(newWidth, newHeight);
        };

        const initResizeTimer = setTimeout(handleResize, 100);
        const onWindowResize = () => requestAnimationFrame(handleResize);
        window.addEventListener('resize', onWindowResize);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.15;
        controls.maxPolarAngle = Math.PI / 2.5;
        controls.minZoom = 0.5;
        controls.maxZoom = 2.0;
        controlsRef.current = controls;

        scene.add(new THREE.AmbientLight(0xffffff, 1.5));

        const handlePointer = (e) => {
            if (!cameraRef.current || !mountRef.current) return;
            const rect = mountRef.current.getBoundingClientRect();
            const touch = e.changedTouches ? e.changedTouches[0] : (e.touches ? e.touches[0] : null);
            const clientX = touch ? touch.clientX : e.clientX;
            const clientY = touch ? touch.clientY : e.clientY;

            const mouse = new THREE.Vector2(
                ((clientX - rect.left) / rect.width) * 2 - 1,
                -((clientY - rect.top) / rect.height) * 2 + 1
            );

            const raycaster = new THREE.Raycaster();
            raycaster.setFromCamera(mouse, cameraRef.current);

            const mapIntersects = raycaster.intersectObjects(objectsRef.current, true);
            if (mapIntersects.length > 0) {
                let target = mapIntersects[0].object;
                while (target && !target.userData?.id && target.parent) {
                    target = target.parent;
                }
                const data = target?.userData;
                if (data?.id) {
                    if (onMapClickRef.current) onMapClickRef.current(data.id);
                    return;
                }
            }
            if (onMapClickRef.current) onMapClickRef.current(null);
        };

        renderer.domElement.addEventListener('click', handlePointer);
        renderer.domElement.addEventListener('touchend', handlePointer);

        const animate = () => {
            if (isUnmountingRef.current) return;
            animationFrameRef.current = requestAnimationFrame(animate);

            if (controlsRef.current) controlsRef.current.update();

            scene.children.forEach(obj => {
                if (obj.name === "active-route" && obj.material) {
                    const data = obj.userData;
                    if (!data.isFullyDrawn) {
                        data.currentPoint += data.drawSpeed;
                        const drawCount = Math.min(Math.floor(data.currentPoint), data.totalPoints);
                        obj.geometry.setDrawRange(0, drawCount);
                        if (data.currentPoint >= data.totalPoints) data.isFullyDrawn = true;
                    } else if (!data.isGlowDone) {
                        data.glowOffset += 0.05;
                        const pulse = Math.sin(data.glowOffset);
                        obj.material.opacity = 0.7 + pulse * 0.3;
                        obj.material.size = 12 + pulse * 4;
                        if (data.glowOffset >= Math.PI) {
                            data.isGlowDone = true;
                            obj.material.opacity = 0.9;
                            obj.material.size = 12;
                        }
                    }
                }
            });

            cameraRef.current.updateMatrixWorld();
            renderer.render(scene, cameraRef.current);
            labelRendererRef.current.render(scene, cameraRef.current);
        };

        animate();

        return () => {
            isUnmountingRef.current = true;
            clearTimeout(initResizeTimer);
            window.removeEventListener('resize', onWindowResize);
            renderer.domElement.removeEventListener('click', handlePointer);
            renderer.domElement.removeEventListener('touchend', handlePointer);

            if (animationFrameRef.current) {
                cancelAnimationFrame(animationFrameRef.current);
            }

            clearRoutes(scene);

            if (circleTextureRef.current) {
                circleTextureRef.current.dispose();
                circleTextureRef.current = null;
            }

            iconTexturesRef.current.forEach((tex) => tex.dispose());
            iconTexturesRef.current.clear();

            scene.traverse((object) => {
                if (object.isMesh || object.isLineSegments) {
                    if (object.geometry) object.geometry.dispose();
                    if (object.material) {
                        const materials = Array.isArray(object.material) ? object.material : [object.material];
                        materials.forEach(mat => mat.dispose());
                    }
                }
            });
            scene.clear();

            renderer.dispose();
            controls.dispose();
            rendererRef.current = null;
            labelRendererRef.current = null;

            if (container) {
                container.innerHTML = "";
            }
        };
    }, []);

    // 2. Swap only the floor meshes & labels in-place when floor or floorData changes (zero WebGL recreation, zero icon blink)
    useEffect(() => {
        let cancelled = false;
        const scene = sceneRef.current;

        const disposeGroup = (group) => {
            if (!group) return;
            group.traverse((obj) => {
                if (obj.isCSS2DObject && obj.element?.parentNode) {
                    obj.element.parentNode.removeChild(obj.element);
                }
                if (obj.isMesh || obj.isLineSegments) {
                    if (obj.geometry) obj.geometry.dispose();
                    if (obj.material) {
                        const materials = Array.isArray(obj.material) ? obj.material : [obj.material].filter(Boolean);
                        materials.forEach((mat) => {
                            // Never dispose shared preloaded icon textures
                            mat.dispose();
                        });
                    }
                }
            });
            scene.remove(group);
        };

        const buildFloor = (data) => {
            if (cancelled || isUnmountingRef.current || !data?.features) return;

            const nextGroup = new THREE.Group();
            const nextObjects = [];

            data.features.forEach((feature) => {
                const props = feature.properties;
                const coords = feature.geometry.coordinates[0];
                if (!coords || coords.length < 3) return;

                const shape = new THREE.Shape();
                shape.moveTo(coords[0][0] - OFFSET_X, coords[0][1] - OFFSET_Y);
                for (let i = 1; i < coords.length; i++) {
                    shape.lineTo(coords[i][0] - OFFSET_X, coords[i][1] - OFFSET_Y);
                }
                const geometry = new THREE.ShapeGeometry(shape);

                let mapColor;
                if (props.type === 'path') {
                    mapColor = 0xcbd5e1;
                } else if (props.type === 'empty') {
                    mapColor = floor === 'first-floor' ? 0xf1f5f9 : 0xe2e8f0;
                } else if (floor === 'first-floor' && props.id.toLowerCase().includes('e-shop')) {
                    mapColor = 0xe2e8f0;
                } else {
                    mapColor = 0xffffff;
                }

                const material = new THREE.MeshBasicMaterial({
                    color: mapColor,
                    side: THREE.DoubleSide,
                    polygonOffset: true,
                    polygonOffsetFactor: (floor === 'first-floor' && props.id === 'wall') ? 2 : 1,
                    polygonOffsetUnits: 1
                });

                const mesh = new THREE.Mesh(geometry, material);
                mesh.rotation.x = Math.PI / 2;

                if (floor === 'first-floor' && props.id === 'wall') {
                    mesh.position.y = -2;
                } else if (floor === 'restaurant-floor' && props.id.includes('wall')) {
                    mesh.position.y = -2;
                } else if (props.type === 'path') {
                    mesh.position.y = 0;
                } else {
                    mesh.position.y = floor === 'restaurant-floor' ? 2 : (floor === 'first-floor' ? 1 : 2);
                }

                mesh.userData = props;

                const edges = new THREE.EdgesGeometry(geometry);
                mesh.add(new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x64748b })));

                nextGroup.add(mesh);
                nextObjects.push(mesh);

                // Add store logo pin OR preloaded facility icon synchronously on the same frame
                geometry.computeBoundingBox();
                const center = new THREE.Vector3();
                geometry.boundingBox.getCenter(center);

                if (props.type === 'retail' || props.type === 'food' || props.type === 'fun' || props.type === 'banking') {
                    if (floor === 'first-floor' && props.id.toLowerCase().includes('e-shop')) return;

                    const wrapper = document.createElement('div');
                    wrapper.className = 'shop-label-wrapper';
                    wrapper.dataset.storeId = props.id;

                    const logoSrc = props.logo_url || `/assets/logos/${props.id}.png`;
                    wrapper.innerHTML = `
                        <div class="shop-circle">
                            <img src="${logoSrc}" onerror="this.src='/assets/logos/default.png'">
                        </div>
                        <div class="shop-name-tag">${props.name}</div>
                    `;

                    const handleClick = (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (onMapClickRef.current) onMapClickRef.current(props.id);
                    };

                    wrapper.addEventListener('click', handleClick, false);
                    wrapper.addEventListener('touchend', (e) => {
                        e.preventDefault();
                        handleClick(e);
                    }, false);

                    const label = new CSS2DObject(wrapper);
                    label.position.set(center.x, mesh.position.y + 10, center.y);
                    nextGroup.add(label);
                } else if (props.icon) {
                    const iconName = props.icon === 'lift' ? 'elevator' : (props.icon === 'stair' ? 'stairs' : props.icon);
                    const texture = getIconTexture(iconName);
                    const iconGeo = new THREE.PlaneGeometry(80, 80);
                    const iconMat = new THREE.MeshBasicMaterial({
                        map: texture,
                        transparent: true,
                        depthWrite: false,
                        side: THREE.DoubleSide
                    });
                    const iconMesh = new THREE.Mesh(iconGeo, iconMat);
                    iconMesh.position.set(center.x, mesh.position.y + 1.0, center.y);
                    iconMesh.rotation.x = -Math.PI / 2;
                    iconMesh.userData = { ...props, isIconMesh: true };
                    nextGroup.add(iconMesh);
                    nextObjects.push(iconMesh);
                }
            });

            if (floor === 'ground-floor') {
                const div = document.createElement('div');
                div.className = 'you-are-here-marker';
                div.innerHTML = `
                    <div class="pulse-ring"></div>
                    <div class="dot"></div>
                    <div class="label">YOU ARE HERE</div>
                `;
                const marker = new CSS2DObject(div);
                marker.position.set(1350 - OFFSET_X, 2, 700 - OFFSET_Y);
                nextGroup.add(marker);
            }

            // Atomic swap: remove old floor and add new floor in the same tick
            disposeGroup(floorGroupRef.current);
            clearRoutes(scene);
            floorGroupRef.current = nextGroup;
            objectsRef.current = nextObjects;
            scene.add(nextGroup);

            if (rendererRef.current && cameraRef.current && labelRendererRef.current) {
                cameraRef.current.updateMatrixWorld();
                rendererRef.current.render(scene, cameraRef.current);
                labelRendererRef.current.render(scene, cameraRef.current);
            }
        };

        if (floorData) {
            buildFloor(floorData);
        } else {
            fetchFloorData(floor).then((p) => buildFloor(p.geojson));
        }

        return () => {
            cancelled = true;
        };
    }, [floor, floorData]);

    // 3. Highlight selected unit and draw/clear navigation route
    useEffect(() => {
        objectsRef.current.forEach(obj => {
            if (obj.userData && !obj.userData.isIconMesh && obj.material?.color) {
                let baseColor;
                if (obj.userData.type === 'path') {
                    baseColor = 0xcbd5e1;
                } else if (obj.userData.type === 'empty') {
                    baseColor = floor === 'first-floor' ? 0xf1f5f9 : 0xe2e8f0;
                } else if (floor === 'first-floor' && obj.userData.id.toLowerCase().includes('e-shop')) {
                    baseColor = 0xe2e8f0;
                } else {
                    baseColor = 0xffffff;
                }
                const targetColor = obj.userData.id === selectedId ? 0xfee2e2 : baseColor;
                obj.material.color.set(targetColor);
            }
        });

        const scene = sceneRef.current;
        const activeRoutes = routes || DEFAULT_NAVIGATION_DATA[floor];
        if (showRoute && selectedId && activeRoutes?.[selectedId]) {
            drawDynamicRoute(scene, selectedId, floor, activeRoutes);
        } else {
            clearRoutes(scene);
        }
    }, [selectedId, showRoute, floor, routes, floorData]);

    const resetCamera = () => {
        if (cameraRef.current && controlsRef.current) {
            cameraRef.current.position.set(800, 500, 800);
            controlsRef.current.target.set(0, 0, 0);
            cameraRef.current.zoom = 1.0;
            cameraRef.current.updateProjectionMatrix();
            controlsRef.current.update();
        }
    };

    // Reset camera when the kiosk idle timer fires
    useEffect(() => {
        if (resetSignal > 0) {
            resetCamera();
        }
    }, [resetSignal]);

    return (
        <section className="map-section" style={{ position: 'relative', width: '100%', height: '100%' }}>
            <div ref={mountRef} className="canvas-container" style={{ width: '100%', height: '100%', position: 'relative' }}></div>
            <button onClick={resetCamera} className="reset-view-btn">RESET VIEW</button>
        </section>
    );
};

export default FloorMap;
