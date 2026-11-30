// Bundled into js/vendor/three.bundle.js as a classic script exposing window.THREE (works from file://).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
window.THREE = Object.assign({}, THREE, { GLTFLoader, OrbitControls, SkeletonUtils, RoundedBoxGeometry, BufferGeometryUtils });
