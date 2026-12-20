import { useEffect, useMemo, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import jssdk from '@htyf-mp/js-sdk';
import { headerGeometry, normalizeCapsule, type Rect } from '../layout/capsule';

/** Refresh delayed host measurements and discard callbacks for earlier orientations. */
export function useCapsule() {
  const window = useWindowDimensions(), insets = useSafeAreaInsets();
  const { width, height, scale, fontScale } = window;
  const layout = useMemo(() => {
    const size = { width, height };
    try {
      return { size, rect: normalizeCapsule(jssdk.getMenuButtonBoundingClientRect(), size) };
    } catch {
      return { size, rect: null };
    }
  }, [width, height, scale, fontScale, insets.top, insets.left, insets.right, insets.bottom]);
  const [measured, setMeasured] = useState<{ layout: typeof layout; rect: Rect | null }>();
  useEffect(() => {
    let active = true;
    if (typeof jssdk.getMenuButtonBoundingClientRectAsync !== 'function') return;
    void Promise.resolve().then(() => jssdk.getMenuButtonBoundingClientRectAsync()).then(raw => {
      if (active) setMeasured({ layout, rect: normalizeCapsule(raw, layout.size) });
    }).catch(() => {
      // Older hosts may expose only the initial synchronous layout.
    });
    return () => { active = false; };
  }, [layout]);
  const capsule = measured?.layout === layout ? measured.rect : layout.rect;
  return { capsule, insets, window, header: headerGeometry(insets.top, capsule, width) };
}
