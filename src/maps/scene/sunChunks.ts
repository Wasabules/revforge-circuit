// Les ombres en cascades dans les nuanceurs de three : toutes les matières éclairées (sol, arbres, bâti, voitures, marques, objets) lisent la même règle.
//
// three n'a pas de cascades en boîtes : ses morceaux de nuanceur sont remplacés une fois, et n'y changent rien tant qu'une scène n'a qu'une
// lumière portant ombre (l'accueil, le showroom). À partir de deux, la première est le soleil et les autres ne portent que leur carte : elles n'éclairent
// pas. Les nombres des cascades sont dans un tableau partagé (`SUN`), que les uniformes de chaque matière désignent sans le copier.
import * as THREE from 'three';
import { FADE } from './cascades.ts';

/**
 * vec4[9] : 0 à 2, le milieu et l'inverse des demi-axes de ce qu'on lit de chaque cascade, dans les coordonnées de sa carte ; 3 et 4, l'échelle
 * et le décalage de la première vers la deuxième, 5 et 6, vers la troisième ; les biais (profondeur de carte) dans les w de 3, 4 et 5 ; 7, les largeurs
 * des trois cartes, et 1 si les ombres sont en marche ; 8, leur hauteur pour une largeur de 1, le filtre de
 * près (1, 3 ou 5), et 1 s'il y a une deuxième cascade.
 */
export const SUN = new Float32Array(36);

/** Les lumières des cascades : le soleil et celles qui ne portent que leur carte. */
export const CASCADES = 3;

const FADE_SLOPE = 1 / (FADE[1] - FADE[0]);

const PARS = /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1 && defined( SHADOWMAP_TYPE_PCF )
	#define SUN_CASCADES
	uniform vec4 uSunMaps[ 9 ];
	// Ce que les cascades ne couvrent pas (0 : tout est lu dans une carte ; 1 : rien).
	float gSunOut = 0.0;
	#define SUN_TAP( X, Y ) textureLod( m, vec3( X, Y, c.z ), 0.0 )
	// Des filtres en tente, fixes au pixel de carte près : rien ne grouille, sans bruit à l'écran. Quatre lectures comparées pour 3 x 3 pixels, neuf pour 5 x 5.
	float sunPcf3( sampler2DShadow m, vec2 n, vec3 c ) {
		vec2 uv = c.xy * n, base = floor( uv + 0.5 ), s = uv + 0.5 - base;
		vec2 w0 = 3.0 - 2.0 * s, w1 = 1.0 + 2.0 * s;
		vec2 p0 = ( base - 1.5 + ( 2.0 - s ) / w0 ) / n, p1 = ( base + 0.5 + s / w1 ) / n;
		return ( w0.y * ( w0.x * SUN_TAP( p0.x, p0.y ) + w1.x * SUN_TAP( p1.x, p0.y ) ) + w1.y * ( w0.x * SUN_TAP( p0.x, p1.y ) + w1.x * SUN_TAP( p1.x, p1.y ) ) ) * 0.0625;
	}
	float sunPcf5( sampler2DShadow m, vec2 n, vec3 c ) {
		vec2 uv = c.xy * n, base = floor( uv + 0.5 ), s = uv + 0.5 - base;
		vec2 w0 = 4.0 - 3.0 * s, w2 = 1.0 + 3.0 * s;
		vec2 p0 = ( base - 2.5 + ( 3.0 - 2.0 * s ) / w0 ) / n, p1 = ( base - 0.5 + ( 3.0 + s ) / 7.0 ) / n, p2 = ( base + 1.5 + s / w2 ) / n;
		float a = w0.x * SUN_TAP( p0.x, p0.y ) + 7.0 * SUN_TAP( p1.x, p0.y ) + w2.x * SUN_TAP( p2.x, p0.y );
		float b = w0.x * SUN_TAP( p0.x, p1.y ) + 7.0 * SUN_TAP( p1.x, p1.y ) + w2.x * SUN_TAP( p2.x, p1.y );
		float d = w0.x * SUN_TAP( p0.x, p2.y ) + 7.0 * SUN_TAP( p1.x, p2.y ) + w2.x * SUN_TAP( p2.x, p2.y );
		return ( w0.y * a + 7.0 * b + w2.y * d ) / 144.0;
	}
	// Au niveau le plus bas, une lecture comparée, lissée par la carte graphique entre quatre pixels.
	float sunLow( sampler2DShadow m, vec2 n, vec3 c ) { return uSunMaps[ 8 ].y > 2.0 ? sunPcf3( m, n, c ) : SUN_TAP( c.x, c.y ); }
	// La part de la cascade suivante en ce point : 0 au milieu de ce qu'on lit, 1 à son bord (un carré aux coins ronds).
	float sunReach( vec2 p, vec4 f ) {
		vec2 a = ( p - f.xy ) * f.zw;
		a *= a;
		return clamp( dot( a, a ) * ${FADE_SLOPE.toFixed(5)} - ${(FADE[0] * FADE_SLOPE).toFixed(5)}, 0.0, 1.0 );
	}
	vec3 sunBias( vec3 c, float b ) {
		#ifdef USE_REVERSED_DEPTH_BUFFER
			c.z += b;
		#else
			c.z -= b;
		#endif
		return c;
	}
	float sunShadow() {
		if ( uSunMaps[ 7 ].w < 0.5 ) {
			gSunOut = 1.0;
			return 1.0;
		}
		vec3 c = vDirectionalShadowCoord[ 0 ].xyz;
		vec2 r = vec2( 1.0, uSunMaps[ 8 ].x );
		float f = sunReach( c.xy, uSunMaps[ 0 ] ), lit = 1.0;
		if ( f < 1.0 ) {
			vec3 p = sunBias( c, uSunMaps[ 3 ].w );
			lit = uSunMaps[ 8 ].y > 4.0 ? sunPcf5( directionalShadowMap[ 0 ], uSunMaps[ 7 ].x * r, p ) : sunLow( directionalShadowMap[ 0 ], uSunMaps[ 7 ].x * r, p );
		}
		if ( f > 0.0 ) {
			float g = 1.0, next = 1.0;
			if ( uSunMaps[ 8 ].z > 0.5 ) {
				vec3 m = c * uSunMaps[ 3 ].xyz + uSunMaps[ 4 ].xyz;
				g = sunReach( m.xy, uSunMaps[ 1 ] );
				if ( g < 1.0 ) next = sunPcf3( directionalShadowMap[ 1 ], uSunMaps[ 7 ].y * r, sunBias( m, uSunMaps[ 4 ].w ) );
			}
			if ( g > 0.0 ) {
				vec3 l = c * uSunMaps[ 5 ].xyz + uSunMaps[ 6 ].xyz;
				float h = sunReach( l.xy, uSunMaps[ 2 ] ), last = 1.0;
				if ( h < 1.0 ) last = sunLow( directionalShadowMap[ 2 ], uSunMaps[ 7 ].z * r, sunBias( l, uSunMaps[ 5 ].w ) );
				next = mix( next, mix( last, 1.0, h ), g );
				gSunOut = f * g * h;
			}
			lit = mix( lit, next, f );
		}
		return lit;
	}
#endif
`;

/**
 * La même règle dans un nuanceur de sommets : `gSunCoord`, la place du point dans la carte de la première cascade, puis `sunShadow()`. Les uniformes de
 * three y sont, sauf ceux que `shadowmap_pars_vertex` déclare déjà.
 */
export const SUN_VERTEX_PARS = `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1 && defined( SHADOWMAP_TYPE_PCF )
	uniform sampler2DShadow directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
	vec3 gSunCoord;
#endif
${PARS.replace('vDirectionalShadowCoord[ 0 ].xyz', 'gSunCoord').replace('uSunMaps[ 8 ].y > 4.0 ? sunPcf5( directionalShadowMap[ 0 ], uSunMaps[ 7 ].x * r, p ) : sunLow(', 'sunLow(')}`;

const LOOP = `#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow`;
const LIT = `		#if defined( SUN_CASCADES ) && UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS
			// Une face à contre-jour ne reçoit rien : inutile d'y lire une ombre.
			#if UNROLLED_LOOP_INDEX == 0
				if ( receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0 ) {
					#ifdef SUN_SHADOW_SHARE
						if ( SUN_SHADOW_SHARE > 0.0 ) directLight.color *= mix( 1.0, sunShadow(), SUN_SHADOW_SHARE );
					#else
						directLight.color *= sunShadow();
					#endif
				}
			#endif
		#elif`;

function swap(chunk: keyof typeof THREE.ShaderChunk, from: string, to: string): void {
  const chunks = THREE.ShaderChunk as Record<string, string>;
  const text = chunks[chunk];
  if (!text.includes(from)) throw new Error(`three a changé : ${chunk} ne contient plus « ${from.slice(0, 60)} »`);
  chunks[chunk] = text.replace(from, () => to);
}

let installed = false;
/** Une fois pour toutes, avant que les matières d'une carte ne se compilent. */
export function installSunChunks(): void {
  if (installed) return;
  installed = true;
  // Une seule coordonnée interpolée : les autres cascades s'en déduisent.
  swap('shadowmap_pars_vertex', 'varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];', `#if NUM_DIR_LIGHT_SHADOWS > 1
			varying vec4 vDirectionalShadowCoord[ 1 ];
		#else
			varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		#endif`);
  swap('shadowmap_pars_fragment', 'varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];', `#if NUM_DIR_LIGHT_SHADOWS > 1
			varying vec4 vDirectionalShadowCoord[ 1 ];
		#else
			varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		#endif`);
  swap('shadowmap_vertex', '#if NUM_DIR_LIGHT_SHADOWS > 0', `#if NUM_DIR_LIGHT_SHADOWS > 1

		shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ 0 ].shadowNormalBias, 0 );
		vDirectionalShadowCoord[ 0 ] = directionalShadowMatrix[ 0 ] * shadowWorldPosition;

	#elif NUM_DIR_LIGHT_SHADOWS > 0`);
  (THREE.ShaderChunk as Record<string, string>).shadowmap_pars_fragment += PARS;
  swap('lights_fragment_begin', LOOP, `${LIT} defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow`);
  // Les lumières des autres cascades n'éclairent pas.
  const chunks = THREE.ShaderChunk as Record<string, string>;
  const begin = chunks.lights_fragment_begin, at = begin.indexOf('getDirectionalLightInfo( directionalLight, directLight );');
  const re = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  const k = begin.indexOf(re, at);
  if (at < 0 || k < 0) throw new Error('three a changé : la boucle des lumières directionnelles');
  chunks.lights_fragment_begin = `${begin.slice(0, k)}#if ! defined( SUN_CASCADES ) || UNROLLED_LOOP_INDEX == 0 || UNROLLED_LOOP_INDEX >= NUM_DIR_LIGHT_SHADOWS
		${re}
		#endif${begin.slice(k + re.length)}`;
  swap('shadowmask_pars_fragment', '#if NUM_DIR_LIGHT_SHADOWS > 0', `#ifdef SUN_CASCADES

	shadow *= receiveShadow ? sunShadow() : 1.0;

	#elif NUM_DIR_LIGHT_SHADOWS > 0`);
  for (const [name, lib] of Object.entries(THREE.ShaderLib)) if (lib.uniforms.directionalShadowMatrix || name === 'physical') lib.uniforms.uSunMaps = { value: SUN };
}
