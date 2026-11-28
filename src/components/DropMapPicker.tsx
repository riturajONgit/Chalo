import React, { useEffect, useRef, useState } from 'react';
import { Loader2, AlertCircle, MapPin, X } from 'lucide-react';

declare global {
  interface Window {
    L?: any;
  }
}

const LEAFLET_CSS_URL = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
const LEAFLET_CSS_INTEGRITY = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';
const LEAFLET_JS_URL = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
const LEAFLET_JS_INTEGRITY = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';

const DEFAULT_REWA_CENTER: [number, number] = [24.5362, 81.3037];

export const DESTINATION_CENTERS: Record<string, [number, number]> = {
  rewa: [24.5362, 81.3037],
  ratahara: [24.5475, 81.3475],
  chorhata: [24.5129, 81.2351],
  ramnai: [24.573, 81.396],
  mukundpur: [24.4265, 81.2423],
  hardi: [24.585, 81.198],
  bansa: [24.442, 81.375],
  govindgarh: [24.3757, 81.2981],
  satna: [24.5775, 80.8322],
  prayagraj: [25.4358, 81.8463],
  khajuraho: [24.8318, 79.9199],
  varanasi: [25.3176, 82.9739],
  jabalpur: [23.1815, 79.9864],
  bhopal: [23.2599, 77.4126],
};

export function getDestinationCenter(destination: string): [number, number] {
  const key = (destination || '').trim().toLowerCase();
  return DESTINATION_CENTERS[key] || DEFAULT_REWA_CENTER;
}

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

    // 1. Load Leaflet 1.9.4 CSS with SRI integrity hash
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

    // 2. Load Leaflet 1.9.4 JS with SRI integrity hash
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

function createPinIcon(L: any) {
  return L.divIcon({
    className: 'chalo-drop-pin',
    html: `<div style="width:28px;height:36px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.55));">
      <svg width="28" height="36" viewBox="0 0 28 36" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M14 1C6.82 1 1 6.82 1 14C1 23.25 14 35 14 35C14 35 27 23.25 27 14C27 6.82 21.18 1 14 1Z" fill="#F59E0B" stroke="#0A0A0A" stroke-width="2"/>
        <circle cx="14" cy="14" r="5" fill="#0A0A0A"/>
      </svg>
    </div>`,
    iconSize: [28, 36],
    iconAnchor: [14, 35],
  });
}

interface DropMapPickerProps {
  destination: string;
  dropCoords: { lat: number; lng: number } | null;
  onSelectCoords: (coords: { lat: number; lng: number }) => void;
  onClearCoords: () => void;
  onClose: () => void;
}

export const DropMapPicker: React.FC<DropMapPickerProps> = ({
  destination,
  dropCoords,
  onSelectCoords,
  onClearCoords,
  onClose,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const onSelectCoordsRef = useRef(onSelectCoords);
  onSelectCoordsRef.current = onSelectCoords;
  const destinationRef = useRef(destination);
  destinationRef.current = destination;
  const dropCoordsRef = useRef(dropCoords);
  dropCoordsRef.current = dropCoords;
  const prevDestinationRef = useRef<string>(destination);

  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');

  // Initialize Leaflet lazily on mount
  useEffect(() => {
    let isCancelled = false;

    async function initMap() {
      setStatus('loading');
      try {
        const L = await loadLeaflet();
        if (isCancelled || !mapContainerRef.current) return;

        const activeDest = destinationRef.current;
        const activeCoords = dropCoordsRef.current;
        prevDestinationRef.current = activeDest;

        const center = activeCoords
          ? ([activeCoords.lat, activeCoords.lng] as [number, number])
          : getDestinationCenter(activeDest);

        const map = L.map(mapContainerRef.current, {
          center,
          zoom: 13,
          zoomControl: true,
          attributionControl: true,
        });

        let tilesLoaded = 0;
        let tileErrors = 0;

        const tileLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>',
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
            markerRef.current = null;
            setStatus('unavailable');
          }
        });

        tileLayer.addTo(map);

        if (activeCoords) {
          markerRef.current = L.marker([activeCoords.lat, activeCoords.lng], {
            icon: createPinIcon(L),
          }).addTo(map);
        }

        map.on('click', (e: any) => {
          if (!e?.latlng) return;
          const lat = Number(e.latlng.lat.toFixed(6));
          const lng = Number(e.latlng.lng.toFixed(6));
          onSelectCoordsRef.current({ lat, lng });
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
      markerRef.current = null;
    };
  }, []);

  // Re-centre map whenever the chosen destination changes
  useEffect(() => {
    if (status !== 'ready' || !mapInstanceRef.current) return;
    if (prevDestinationRef.current !== destination) {
      prevDestinationRef.current = destination;
      const center = getDestinationCenter(destination);
      mapInstanceRef.current.setView(center, 13);
    }
  }, [destination, status]);

  // Update pin marker whenever dropCoords changes
  useEffect(() => {
    if (status !== 'ready' || !mapInstanceRef.current || !window.L) return;
    const map = mapInstanceRef.current;
    const L = window.L;

    if (dropCoords) {
      if (markerRef.current) {
        markerRef.current.setLatLng([dropCoords.lat, dropCoords.lng]);
      } else {
        markerRef.current = L.marker([dropCoords.lat, dropCoords.lng], {
          icon: createPinIcon(L),
        }).addTo(map);
      }
    } else if (markerRef.current) {
      map.removeLayer(markerRef.current);
      markerRef.current = null;
    }
  }, [dropCoords, status]);

  if (status === 'unavailable') {
    return (
      <div className="p-3 rounded-xl bg-[#0A0A0A] border border-[#262626] text-xs text-[#A3A3A3] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-[#F59E0B] shrink-0" />
          <span>Map unavailable. Type your drop address.</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Dismiss map message"
          className="p-1 text-[#A3A3A3] hover:text-white rounded cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2 pt-1">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-[#A3A3A3] flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
          <span>
            {dropCoords
              ? 'Tap anywhere on the map to move the drop pin'
              : `Tap the map to place your drop pin${destination ? ` in ${destination}` : ''}`}
          </span>
        </span>
        <button
          type="button"
          onClick={onClose}
          className="text-xs text-[#A3A3A3] hover:text-white underline underline-offset-2 shrink-0 cursor-pointer"
        >
          Hide map
        </button>
      </div>

      {/* Stacking context isolated at z-0 so Leaflet controls never overlap sticky fare bar or tab bar */}
      <div className="relative z-0 isolate w-full h-[240px] md:h-[320px] rounded-xl overflow-hidden border border-[#262626] bg-[#0A0A0A]">
        {status === 'loading' && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[#0A0A0A] text-[#A3A3A3] text-xs">
            <Loader2 className="w-5 h-5 animate-spin text-[#F59E0B]" />
            <span>Loading map...</span>
          </div>
        )}
        <div ref={mapContainerRef} className="w-full h-full text-neutral-900" />
      </div>

      {dropCoords && (
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-xs text-[#22c55e] font-semibold flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>Drop pin set</span>
            <span className="text-[11px] font-normal font-mono text-[#A3A3A3]">
              {dropCoords.lat.toFixed(5)}, {dropCoords.lng.toFixed(5)}
            </span>
          </span>
          <button
            type="button"
            onClick={onClearCoords}
            className="text-xs text-[#A3A3A3] hover:text-white underline underline-offset-2 shrink-0 cursor-pointer"
          >
            Clear
          </button>
        </div>
      )}
    </div>
  );
};
