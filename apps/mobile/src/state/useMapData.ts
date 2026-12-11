import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { onlineQuery } from '@danbro96/lupira-expo-query/onlineQuery';
import type { FeatureCollection } from 'geojson';
import { getHotspots } from '@lupira/maps-api/fetch/cal';
import { getPhotoMap } from '@lupira/maps-api/fetch/photo';
import type { MapViewport } from '@danbro96/lupira-domain-places/geo';
import { dayBounds } from '@danbro96/lupira-domain-core/temporal';
import {
  EMPTY_FEATURES,
  contactFeatures,
  currentFixFeatures,
  eventFeatures,
  hotspotFeatures,
  photoFeatures,
  savedPlaceFeatures,
  trackFeatures,
  visitExtentFeatures,
  visitFeatures,
  TRACK_MAX_GAP_S,
} from '@lupira/maps-domain/mapFeatures';
import { useCalendars } from './useContainers';
import { useCurrentFixes, useThinnedTrack, useTrips, useVisits } from './useMovement';
import { useMyContactId } from './useMe';
import { useOccurrencesBetween } from './useOccurrences';
import { usePlaceCoords } from './usePlaceLookup';
import { useParentsHomes, useResidencyRows } from './useResidencies';
import { useSavedPlaces } from './usePlaces';

/** GeoJSON layers for the map. Every key sits under a root the read cache persists (`sync/queryClient`), so
 *  a cold start offline still draws what was last seen. */

export type EventFeatures = { features: FeatureCollection; unmappableCount: number };

const NO_EVENTS: EventFeatures = { features: EMPTY_FEATURES, unmappableCount: 0 };

/** Event pins over the local days [fromDay, toDay]: one per item and place, at its earliest occurrence in range. */
export function useEventFeatures(fromDay: string, toDay: string, enabled: boolean): EventFeatures {
  const occurrencesQ = useOccurrencesBetween(
    dayBounds(Temporal.PlainDate.from(fromDay)).start.toString(),
    dayBounds(Temporal.PlainDate.from(toDay)).end.toString(),
    enabled,
  );
  const occurrences = useMemo(
    () => [...(occurrencesQ.data ?? [])].sort((a, b) => Date.parse(a.start) - Date.parse(b.start)),
    [occurrencesQ.data],
  );
  const calendarsQ = useCalendars();
  const places = usePlaceCoords(useMemo(() => occurrences.map((o) => o.placeId), [occurrences]));

  return useMemo(() => {
    if (!enabled) return NO_EVENTS;
    const colorByCalendar = new Map((calendarsQ.data ?? []).map((c) => [c.id, c.color ?? null]));
    return eventFeatures(
      occurrences.map((o) => {
        const calendarId = o.calendarIds.find((id) => colorByCalendar.has(id)) ?? o.calendarIds[0] ?? null;
        return {
          itemId: o.id,
          title: o.title,
          start: o.start,
          originalStart: o.originalStart,
          calendarId,
          color: (calendarId ? colorByCalendar.get(calendarId) : null) ?? null,
          placeId: o.placeId,
          hasLocationLabel: Boolean(o.locationLabel),
        };
      }),
      places,
    );
  }, [enabled, occurrences, places, calendarsQ.data]);
}

/** Geotagged photos in the viewport, clustered by the server for its zoom, so panning refetches rather
 *  than holding the whole library; thumbnails are presigned URLs valid for hours. */
export function usePhotoFeatures(viewport: MapViewport | null, fromIso: string | null, enabled: boolean): FeatureCollection {
  const q = useQuery({
    ...onlineQuery(['map', 'photos', viewport?.bbox, viewport?.zoom, fromIso], () =>
      getPhotoMap({ ...viewport!, ...(fromIso ? { from: fromIso } : {}) })),
    enabled: enabled && viewport !== null,
  });

  return enabled ? photoFeatures(q.data?.features ?? []) : EMPTY_FEATURES;
}

export type MovementFeatures = { visits: FeatureCollection; extents: FeatureCollection; track: FeatureCollection; current: FeatureCollection };

const EMPTY_MOVEMENT: MovementFeatures = { visits: EMPTY_FEATURES, extents: EMPTY_FEATURES, track: EMPTY_FEATURES, current: EMPTY_FEATURES };
/** Where you've been: dwell circles with extent rings, trip lines in the trip's mode, and the last fix each device
 *  reported. `live` polls the current fixes — only while the map is on screen. */
export function useMovementFeatures(fromIso: string, toIso: string, enabled: boolean, live: boolean): MovementFeatures {
  const visitsQ = useVisits(fromIso, toIso, enabled);
  const tripsQ = useTrips(fromIso, toIso, enabled);
  const trackQ = useThinnedTrack(fromIso, toIso, enabled);
  const currentQ = useCurrentFixes(enabled, live);

  if (!enabled) return EMPTY_MOVEMENT;
  const visits = visitsQ.data ?? [];
  return {
    visits: visitFeatures(visits),
    extents: visitExtentFeatures(visits),
    track: trackFeatures(
      (trackQ.data ?? []).map((p) => ({ lat: p.lat, lon: p.lon, ts: p.ts, activity: p.activity ?? null })),
      visits,
      (tripsQ.data ?? []).map((t) => ({ ...t, activity: t.dominantActivity ?? null })),
      TRACK_MAX_GAP_S,
    ),
    current: currentFixFeatures(currentQ.data ?? []),
  };
}

/** Contact pins — co-located contacts (a household) merge into one pin, and your parents' home is named as such.
 *  Current residencies only; residency history is a web-only nicety not worth the phone screen. */
export function useContactFeatures(enabled: boolean): FeatureCollection {
  const rows = useResidencyRows(enabled);
  const parents = useParentsHomes(useMyContactId(), rows);
  const places = usePlaceCoords(rows.map((r) => r.placeId));

  if (!enabled) return EMPTY_FEATURES;
  return contactFeatures(rows, places, new Map(parents.map((p) => [p.placeId, p.label]))).features;
}

/** Saved-place pins (favorites first is the API's order; gazetteer link or raw pin). */
export function useSavedPlaceFeatures(enabled: boolean): FeatureCollection {
  const q = useSavedPlaces(enabled);

  return enabled ? savedPlaceFeatures(q.data ?? []) : EMPTY_FEATURES;
}

/** Hotspots from `fromIso` (all-time when null) up to now, ranked by active days. */
export function useHotspotFeatures(fromIso: string | null, enabled: boolean): FeatureCollection {
  const q = useQuery({
    ...onlineQuery(['map', 'hotspots', fromIso], () => getHotspots(fromIso ? { from: fromIso } : undefined)),
    enabled,
    staleTime: 600_000,
  });

  return enabled ? hotspotFeatures(q.data ?? []) : EMPTY_FEATURES;
}
