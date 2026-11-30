import React, { useEffect, useRef, useState } from 'react';
import { Loader2, AlertCircle, MapPin } from 'lucide-react';

declare global {
  interface Window {
    L?: any;
  }
}

const LEAFLET_CSS_URL = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
const LEAFLET_CSS_INTEGRITY = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';
const LEAFLET_JS_URL = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
const LEAFLET_JS_INTEGRITY = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';

const REWA_CENTER: [number, number] = [24.56, 81.3];

let leafletLoadPromise: Promise<any> | null = null;

function loadLeaflet(): Promise<any> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.L) {
    return Promise.resolve(window.L);
  }
  if (leafletLoadPromise) {
    return leafletLoadPromise;
  }

  leafletLoadPromise = new Promise((resolve, reject) => {
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        leafletLoadPromise = null;
        reject(new Error('Leaflet load timeout'));
      }
    }, 12000);

    const finishResolve = (L: any) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      resolve(L);
    };

    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      leafletLoadPromise = null;
      reject(err);
    };

    const cssPromise = new Promise<void>((resCss, rejCss) => {
      const existingLink = document.querySelector<HTMLLinkElement>(`link[href="${LEAFLET_CSS_URL}"]`);
      if (existingLink) {
        resCss();
        return;
      }
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = LEAFLET_CSS_URL;
      link.integrity = LEAFLET_CSS_INTEGRITY;
      link.crossOrigin = '';
      link.onload = () => resCss();
      link.onerror = () => {
        link.remove();
        rejCss(new Error('Failed to load Leaflet CSS'));
      };
      document.head.appendChild(link);
    });

    const jsPromise = new Promise<any>((resJs, rejJs) => {
      if (window.L) {
        resJs(window.L);
        return;
      }
      const existingScript = document.querySelector<HTMLScriptElement>(`script[src="${LEAFLET_JS_URL}"]`);
      if (existingScript) {
        existingScript.addEventListener('load', () => {
          if (window.L) resJs(window.L);
          else rejJs(new Error('Leaflet global missing'));
        });
        existingScript.addEventListener('error', () => {
          existingScript.remove();
          rejJs(new Error('Failed to load Leaflet JS'));
        });
        return;
      }
      const script = document.createElement('script');
      script.src = LEAFLET_JS_URL;
      script.integrity = LEAFLET_JS_INTEGRITY;
      script.crossOrigin = '';
      script.async = true;
      script.onload = () => {
        if (window.L) {
          resJs(window.L);
        } else {
          script.remove();
          rejJs(new Error('Leaflet global missing after script load'));
        }
      };
      script.onerror = () => {
        script.remove();
        rejJs(new Error('Failed to load Leaflet JS'));
      };
      document.head.appendChild(script);
    });

    Promise.all([cssPromise, jsPromise])
      .then(([, L]) => finishResolve(L))
      .catch((err) => finishReject(err instanceof Error ? err : new Error('Failed to load Leaflet')));
  });

  return leafletLoadPromise;
}

function createPinIcon(L: any, color: string, innerColor: string) {
  return L.divIcon({
    className: 'chalo-map-pin',
    html: `<div style="width:28px;height:36px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.55));">
      <svg width="28" height="36" viewBox="0 0 28 36" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M14 1C6.82 1 1 6.82 1 14C1 23.25 14 35 14 35C14 35 27 23.25 27 14C27 6.82 21.18 1 14 1Z" fill="${color}" stroke="#0A0A0A" stroke-width="2"/>
        <circle cx="14" cy="14" r="5" fill="${innerColor}"/>
      </svg>
    </div>`,
    iconSize: [28, 36],
    iconAnchor: [14, 35],
  });
}

export interface LatLngPoint {
  lat: number;
  lng: number;
}

interface InCityPinMapProps {
  pickupCoords: LatLngPoint | null;
  dropCoords: LatLngPoint | null;
  onSetPickup: (coords: LatLngPoint) => void;
  onSetDrop: (coords: LatLngPoint) => void;
  onMapUnavailable?: (unavailable: boolean) => void;
}

export const InCityPinMap: React.FC<InCityPinMapProps> = ({
  pickupCoords,
  dropCoords,
  onSetPickup,
  onSetDrop,
  onMapUnavailable,
}) => {
  const [activeMode, setActiveMode] = useState<'pickup' | 'drop'>('pickup');
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  const pickupMarkerRef = useRef<any>(null);
  const dropMarkerRef = useRef<any>(null);
  const lineRef = useRef<any>(null);

  const activeModeRef = useRef<'pickup' | 'drop'>(activeMode);
  activeModeRef.current = activeMode;
  const onSetPickupRef = useRef(onSetPickup);
  onSetPickupRef.current = onSetPickup;
  const onSetDropRef = useRef(onSetDrop);
  onSetDropRef.current = onSetDrop;
  const onMapUnavailableRef = useRef(onMapUnavailable);
  onMapUnavailableRef.current = onMapUnavailable;
  const pickupCoordsRef = useRef(pickupCoords);
  pickupCoordsRef.current = pickupCoords;
  const dropCoordsRef = useRef(dropCoords);
  dropCoordsRef.current = dropCoords;

  // Load Leaflet & tiles immediately when the form opens
  useEffect(() => {
    let isCancelled = false;

    async function initMap() {
      setStatus('loading');
      onMapUnavailableRef.current?.(false);

      try {
        const L = await loadLeaflet();
        if (isCancelled || !mapContainerRef.current) return;

        const map = L.map(mapContainerRef.current, {
          center: REWA_CENTER,
          zoom: 13,
          zoomControl: true,
          attributionControl: true,
        });

        let tilesLoaded = 0;
        let tileErrors = 0;

        const tileLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>',
        });

        tileLayer.on('tileload', () => {
          tilesLoaded += 1;
        });

        tileLayer.on('tileerror', () => {
          tileErrors += 1;
          if (!isCancelled && tilesLoaded === 0 && tileErrors >= 3) {
            try {
              map.remove();
            } catch {
              // ignore
            }
            mapInstanceRef.current = null;
            pickupMarkerRef.current = null;
            dropMarkerRef.current = null;
            lineRef.current = null;
            setStatus('unavailable');
            onMapUnavailableRef.current?.(true);
          }
        });

        tileLayer.addTo(map);

        map.on('click', (e: any) => {
          if (!e?.latlng) return;
          const coords: LatLngPoint = {
            lat: Number(e.latlng.lat.toFixed(6)),
            lng: Number(e.latlng.lng.toFixed(6)),
          };
          if (activeModeRef.current === 'pickup') {
            onSetPickupRef.current(coords);
          } else {
            onSetDropRef.current(coords);
          }
        });

        mapInstanceRef.current = map;
        setStatus('ready');

        window.setTimeout(() => {
          if (!isCancelled && mapInstanceRef.current) {
            mapInstanceRef.current.invalidateSize();
          }
        }, 120);
      } catch (err) {
        console.warn('Leaflet map load failed:', err);
        if (!isCancelled) {
          setStatus('unavailable');
          onMapUnavailableRef.current?.(true);
        }
      }
    }

    initMap();

    return () => {
      isCancelled = true;
      if (mapInstanceRef.current) {
        try {
          mapInstanceRef.current.remove();
        } catch {
          // ignore
        }
        mapInstanceRef.current = null;
      }
      pickupMarkerRef.current = null;
      dropMarkerRef.current = null;
      lineRef.current = null;
    };
  }, []);

  // Sync green pickup pin, saffron drop pin, and dashed line between them
  useEffect(() => {
    if (status !== 'ready' || !mapInstanceRef.current || !window.L) return;
    const map = mapInstanceRef.current;
    const L = window.L;

    // Pickup pin (green)
    if (pickupCoords) {
      if (pickupMarkerRef.current) {
        pickupMarkerRef.current.setLatLng([pickupCoords.lat, pickupCoords.lng]);
      } else {
        pickupMarkerRef.current = L.marker([pickupCoords.lat, pickupCoords.lng], {
          icon: createPinIcon(L, '#22c55e', '#ffffff'),
        }).addTo(map);
      }
      try {
        if (!map.getBounds().contains([pickupCoords.lat, pickupCoords.lng])) {
          map.panTo([pickupCoords.lat, pickupCoords.lng]);
        }
      } catch {
        // ignore bounds check before map ready
      }
    } else if (pickupMarkerRef.current) {
      map.removeLayer(pickupMarkerRef.current);
      pickupMarkerRef.current = null;
    }

    // Drop pin (saffron)
    if (dropCoords) {
      if (dropMarkerRef.current) {
        dropMarkerRef.current.setLatLng([dropCoords.lat, dropCoords.lng]);
      } else {
        dropMarkerRef.current = L.marker([dropCoords.lat, dropCoords.lng], {
          icon: createPinIcon(L, '#F59E0B', '#0A0A0A'),
        }).addTo(map);
      }
    } else if (dropMarkerRef.current) {
      map.removeLayer(dropMarkerRef.current);
      dropMarkerRef.current = null;
    }

    // Dashed line between pickup and drop once both are set
    if (pickupCoords && dropCoords) {
      const latlngs = [
        [pickupCoords.lat, pickupCoords.lng],
        [dropCoords.lat, dropCoords.lng],
      ];
      if (lineRef.current) {
        lineRef.current.setLatLngs(latlngs);
      } else {
        lineRef.current = L.polyline(latlngs, {
          color: '#F59E0B',
          weight: 3,
          dashArray: '8, 8',
          opacity: 0.9,
        }).addTo(map);
      }
    } else if (lineRef.current) {
      map.removeLayer(lineRef.current);
      lineRef.current = null;
    }
  }, [pickupCoords, dropCoords, status]);

  if (status === 'unavailable') {
    return (
      <div className="p-3.5 rounded-xl bg-[#0A0A0A] border border-[#262626] text-xs text-[#A3A3A3] flex items-center gap-2.5">
        <AlertCircle className="w-4 h-4 text-[#F59E0B] shrink-0" />
        <span>Map unavailable. Type your pickup and drop addresses.</span>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {/* Mode Toggle above map: Set pickup / Set drop */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setActiveMode('pickup')}
          className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
            activeMode === 'pickup'
              ? 'bg-[#22c55e]/20 border-2 border-[#22c55e] text-white shadow-sm'
              : 'bg-[#0A0A0A] border border-[#262626] text-[#A3A3A3] hover:text-white'
          }`}
        >
          <span className="w-2.5 h-2.5 rounded-full bg-[#22c55e] shrink-0" />
          <span>Set pickup</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveMode('drop')}
          className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
            activeMode === 'drop'
              ? 'bg-[#F59E0B]/20 border-2 border-[#F59E0B] text-white shadow-sm'
              : 'bg-[#0A0A0A] border border-[#262626] text-[#A3A3A3] hover:text-white'
          }`}
        >
          <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B] shrink-0" />
          <span>Set drop</span>
        </button>
      </div>

      {/* Helper prompt */}
      <p className="text-xs text-[#A3A3A3] flex items-center gap-1.5">
        <MapPin className={`w-3.5 h-3.5 shrink-0 ${activeMode === 'pickup' ? 'text-[#22c55e]' : 'text-[#F59E0B]'}`} />
        <span>
          {activeMode === 'pickup'
            ? 'Tap the map to place or move your green pickup pin'
            : 'Tap the map to place or move your saffron drop pin'}
        </span>
      </p>

      {/* Full-width map: 280px mobile, 360px desktop, isolated z-0 stacking context */}
      <div className="relative z-0 isolate w-full h-[280px] md:h-[360px] rounded-xl overflow-hidden border border-[#262626] bg-[#0A0A0A]">
        {status === 'loading' && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[#0A0A0A] text-[#A3A3A3] text-xs">
            <Loader2 className="w-5 h-5 animate-spin text-[#F59E0B]" />
            <span>Loading Rewa map...</span>
          </div>
        )}
        <div ref={mapContainerRef} className="w-full h-full text-neutral-900" />
      </div>

      {/* Live coordinates under the map in small grey text */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 px-0.5 text-[11px] font-mono text-[#A3A3A3]">
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#22c55e] shrink-0" />
          <span>
            Pickup:{' '}
            {pickupCoords
              ? `${pickupCoords.lat.toFixed(4)}, ${pickupCoords.lng.toFixed(4)}`
              : 'not set'}
          </span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#F59E0B] shrink-0" />
          <span>
            Drop:{' '}
            {dropCoords
              ? `${dropCoords.lat.toFixed(4)}, ${dropCoords.lng.toFixed(4)}`
              : 'not set'}
          </span>
        </span>
      </div>
    </div>
  );
};
